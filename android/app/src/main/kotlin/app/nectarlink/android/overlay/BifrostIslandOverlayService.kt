// SPDX-License-Identifier: GPL-3.0-or-later
package app.nectarlink.android.overlay

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.WindowManager
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import app.nectarlink.android.ui.Preferences
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/**
 * Floating Android Dynamic Island overlay (`TYPE_APPLICATION_OVERLAY`) anchored
 * near the top display cutout / camera notch.
 *
 * Uses a direct main-thread `WindowManager` controller so background events
 * (file transfers, PC clipboard sync, Windows notifications) work reliably on
 * Android 12–15 without `BackgroundServiceStartNotAllowedException`.
 */
class BifrostIslandOverlayService : LifecycleService() {

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        handleIntent(this, intent)
        stopSelf()
        return START_NOT_STICKY
    }

    sealed interface OverlayPayload {
        data class ClipboardSync(val device: String, val text: String) : OverlayPayload
        data class DesktopNotification(val appName: String, val title: String, val body: String) : OverlayPayload
        data class FileReceived(val device: String, val title: String) : OverlayPayload
    }

    private object OverlayController :
        LifecycleOwner,
        SavedStateRegistryOwner,
        ViewModelStoreOwner {

        private const val TAG = "BifrostIsland"

        private val mainHandler = Handler(Looper.getMainLooper())
        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        private val lifecycleRegistry = LifecycleRegistry(this)
        private val savedStateController = SavedStateRegistryController.create(this)
        private val store = ViewModelStore()

        private var initialized = false
        private var windowManager: WindowManager? = null
        private var composeView: ComposeView? = null
        private var autoCollapseJob: Job? = null
        private var dismissJob: Job? = null

        val payloadState = MutableStateFlow<OverlayPayload?>(null)
        val maxWidthDpState = mutableIntStateOf(356)

        override val lifecycle: Lifecycle
            get() = lifecycleRegistry

        override val savedStateRegistry: SavedStateRegistry
            get() = savedStateController.savedStateRegistry

        override val viewModelStore: ViewModelStore
            get() = store

        private fun ensureLifecycleInitialized() {
            if (initialized) return
            savedStateController.performRestore(null)
            lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_CREATE)
            initialized = true
        }

        private fun buildLayoutParams(ctx: Context): WindowManager.LayoutParams {
            val density = ctx.resources.displayMetrics.density
            val yPx = (density * Preferences.islandYOffsetDp(ctx).toFloat()).toInt()
            val xPx = (density * Preferences.islandXOffsetDp(ctx).toFloat()).toInt()
            return WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                } else {
                    @Suppress("DEPRECATION")
                    WindowManager.LayoutParams.TYPE_PHONE
                },
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT,
            ).apply {
                gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                x = xPx
                y = yPx
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
        }

        fun show(context: Context, payload: OverlayPayload) {
            val appCtx = context.applicationContext
            if (!canDrawOverlays(appCtx)) {
                Log.d(TAG, "Overlay permission not granted; skipping island display")
                return
            }
            mainHandler.post {
                showOnMain(appCtx, payload)
            }
        }

        fun refreshLayout(context: Context) {
            val appCtx = context.applicationContext
            if (!canDrawOverlays(appCtx)) return
            mainHandler.post {
                maxWidthDpState.intValue = Preferences.islandWidthDp(appCtx)
                val view = composeView ?: return@post
                runCatching {
                    windowManager?.updateViewLayout(view, buildLayoutParams(appCtx))
                }.onFailure { Log.w(TAG, "updateViewLayout failed", it) }
                dismissAfter(appCtx, Preferences.islandDurationMs(appCtx))
            }
        }

        fun dismiss() {
            mainHandler.post {
                dismissNow()
            }
        }

        private fun showOnMain(appCtx: Context, payload: OverlayPayload) {
            ensureLifecycleInitialized()
            dismissJob?.cancel()
            maxWidthDpState.intValue = Preferences.islandWidthDp(appCtx)

            val wm = windowManager ?: appCtx.getSystemService(WindowManager::class.java).also {
                windowManager = it
            } ?: return

            val params = buildLayoutParams(appCtx)
            val existing = composeView
            if (existing != null) {
                runCatching { wm.updateViewLayout(existing, params) }
            } else {
                lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_START)
                lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_RESUME)

                val view = ComposeView(appCtx).apply {
                    setViewTreeLifecycleOwner(OverlayController)
                    setViewTreeViewModelStoreOwner(OverlayController)
                    setViewTreeSavedStateRegistryOwner(OverlayController)
                    setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindow)
                    setContent {
                        val currentPayload by payloadState.collectAsState()
                        val maxWidthDp = maxWidthDpState.intValue
                        BifrostIslandPill(
                            payload = currentPayload,
                            maxWidthDp = maxWidthDp,
                            onCopyClipboard = { text ->
                                val mgr = appCtx.getSystemService(ClipboardManager::class.java)
                                mgr?.setPrimaryClip(ClipData.newPlainText("Bifrost PC Sync", text))
                                dismissAfter(appCtx, 900L)
                            },
                            onDismiss = { dismissNow() },
                        )
                    }
                }

                val added = runCatching {
                    wm.addView(view, params)
                    composeView = view
                }.onFailure {
                    Log.w(TAG, "Failed to attach Dynamic Island overlay view", it)
                }.isSuccess
                if (!added) return
            }

            payloadState.value = payload
            dismissAfter(appCtx, Preferences.islandDurationMs(appCtx))
        }

        private fun dismissAfter(appCtx: Context, delayMs: Long) {
            autoCollapseJob?.cancel()
            autoCollapseJob = scope.launch {
                delay(delayMs)
                dismissNow()
            }
        }

        private fun dismissNow() {
            autoCollapseJob?.cancel()
            dismissJob?.cancel()
            payloadState.value = null
            dismissJob = scope.launch {
                delay(220L)
                val view = composeView ?: return@launch
                composeView = null
                runCatching { windowManager?.removeViewImmediate(view) }
                if (initialized) {
                    runCatching {
                        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_PAUSE)
                        lifecycleRegistry.handleLifecycleEvent(Lifecycle.Event.ON_STOP)
                    }
                }
            }
        }
    }

    companion object {
        private const val ACTION_CLIPBOARD = "app.nectarlink.android.overlay.CLIPBOARD"
        private const val ACTION_NOTIFICATION = "app.nectarlink.android.overlay.NOTIFICATION"
        private const val ACTION_FILE_RECEIVED = "app.nectarlink.android.overlay.FILE_RECEIVED"
        private const val ACTION_PREVIEW = "app.nectarlink.android.overlay.PREVIEW"
        private const val ACTION_UPDATE_LAYOUT = "app.nectarlink.android.overlay.UPDATE_LAYOUT"
        private const val ACTION_DISMISS = "app.nectarlink.android.overlay.DISMISS"

        private const val EXTRA_PREVIEW = "preview"
        private const val EXTRA_SOURCE = "source"
        private const val EXTRA_APP_NAME = "app_name"
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_BODY = "body"

        fun canDrawOverlays(context: Context): Boolean = Settings.canDrawOverlays(context)

        private fun handleIntent(context: Context, intent: Intent?) {
            if (!canDrawOverlays(context)) return
            when (intent?.action) {
                ACTION_CLIPBOARD -> {
                    val preview = intent.getStringExtra(EXTRA_PREVIEW).orEmpty().trim()
                    val device = intent.getStringExtra(EXTRA_SOURCE).orEmpty().ifBlank { "PC" }
                    if (preview.isNotEmpty()) {
                        OverlayController.show(context, OverlayPayload.ClipboardSync(device = device, text = preview))
                    }
                }
                ACTION_NOTIFICATION -> {
                    val appName = intent.getStringExtra(EXTRA_APP_NAME).orEmpty().ifBlank { "Windows" }
                    val title = intent.getStringExtra(EXTRA_TITLE).orEmpty()
                    val body = intent.getStringExtra(EXTRA_BODY).orEmpty()
                    if (title.isNotEmpty() || body.isNotEmpty()) {
                        OverlayController.show(
                            context,
                            OverlayPayload.DesktopNotification(
                                appName = appName,
                                title = title.ifBlank { appName },
                                body = body,
                            ),
                        )
                    }
                }
                ACTION_FILE_RECEIVED -> {
                    val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "File" }
                    val device = intent.getStringExtra(EXTRA_SOURCE).orEmpty().ifBlank { "PC" }
                    OverlayController.show(context, OverlayPayload.FileReceived(device = device, title = title))
                }
                ACTION_PREVIEW -> showTestPreview(context)
                ACTION_UPDATE_LAYOUT -> refreshLiveLayout(context)
                ACTION_DISMISS -> dismiss(context)
            }
        }

        fun showTestPreview(context: Context): Boolean {
            if (!canDrawOverlays(context)) return false
            OverlayController.show(
                context,
                OverlayPayload.DesktopNotification(
                    appName = "Bifrost Island",
                    title = "Dynamic Island Ready",
                    body = "Adjust offsets below to align with your camera cutout.",
                ),
            )
            return true
        }

        fun refreshLiveLayout(context: Context) {
            OverlayController.refreshLayout(context)
        }

        fun dismiss(context: Context) {
            OverlayController.dismiss()
        }

        fun showClipboardSync(context: Context, deviceName: String, textPreview: String) {
            if (!canDrawOverlays(context) ||
                !Preferences.isIslandEnabled(context) ||
                !Preferences.isIslandShowClipboard(context) ||
                textPreview.isBlank()
            ) {
                return
            }
            OverlayController.show(
                context,
                OverlayPayload.ClipboardSync(
                    device = deviceName.ifBlank { "PC" },
                    text = textPreview.take(180),
                ),
            )
        }

        fun showDesktopNotification(context: Context, appName: String, title: String, body: String) {
            if (!canDrawOverlays(context) ||
                !Preferences.isIslandEnabled(context) ||
                !Preferences.isIslandShowNotifications(context)
            ) {
                return
            }
            val safeTitle = title.ifBlank { appName.ifBlank { "Windows" } }
            OverlayController.show(
                context,
                OverlayPayload.DesktopNotification(
                    appName = appName.ifBlank { "Windows" },
                    title = safeTitle,
                    body = body,
                ),
            )
        }

        fun showFileReceived(context: Context, deviceName: String, title: String) {
            if (!canDrawOverlays(context) ||
                !Preferences.isIslandEnabled(context) ||
                !Preferences.isIslandShowFiles(context) ||
                title.isBlank()
            ) {
                return
            }
            OverlayController.show(
                context,
                OverlayPayload.FileReceived(
                    device = deviceName.ifBlank { "PC" },
                    title = title,
                ),
            )
        }
    }
}

private val ObsidianSurface = Color(0xFF09090B)
private val ObsidianElevated = Color(0xFF121216)
private val ElectricCyan = Color(0xFF22D3EE)
private val HairlineBorder = Color(0x1FFFFFFF)

@Composable
private fun BifrostIslandPill(
    payload: BifrostIslandOverlayService.OverlayPayload?,
    maxWidthDp: Int,
    onCopyClipboard: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(payload) {
        visible = payload != null
    }

    AnimatedVisibility(
        visible = visible && payload != null,
        enter = fadeIn() + scaleIn(
            initialScale = 0.88f,
            animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        ),
        exit = fadeOut() + scaleOut(targetScale = 0.9f),
    ) {
        val current = payload ?: return@AnimatedVisibility
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = ObsidianSurface,
            border = BorderStroke(1.dp, HairlineBorder),
            modifier = Modifier
                .widthIn(min = 240.dp, max = maxWidthDp.dp)
                .clickable { onDismiss() },
        ) {
            when (current) {
                is BifrostIslandOverlayService.OverlayPayload.ClipboardSync -> {
                    var copied by remember(current.text) { mutableStateOf(false) }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .background(ElectricCyan.copy(alpha = 0.16f), RoundedCornerShape(6.dp))
                                .padding(horizontal = 6.dp, vertical = 3.dp),
                        ) {
                            Text(
                                text = "CLIP",
                                color = ElectricCyan,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "From ${current.device}",
                                color = Color(0xFFA1A1AA),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Medium,
                            )
                            Text(
                                text = current.text,
                                color = Color(0xFFFAFAFA),
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .background(
                                    if (copied) ElectricCyan else ObsidianElevated,
                                    RoundedCornerShape(10.dp),
                                )
                                .clickable {
                                    copied = true
                                    onCopyClipboard(current.text)
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = if (copied) "Copied" else "Tap to Copy",
                                color = if (copied) ObsidianSurface else ElectricCyan,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
                is BifrostIslandOverlayService.OverlayPayload.DesktopNotification -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .background(ElectricCyan.copy(alpha = 0.16f), RoundedCornerShape(6.dp))
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = "PC",
                                    color = ElectricCyan,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            Text(
                                text = current.appName,
                                color = Color(0xFFA1A1AA),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Spacer(modifier = Modifier.weight(1f))
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .background(ElectricCyan, RoundedCornerShape(3.dp)),
                            )
                        }
                        Text(
                            text = current.title,
                            color = Color(0xFFFAFAFA),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (current.body.isNotBlank()) {
                            Text(
                                text = current.body,
                                color = Color(0xFFD4D4D8),
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                is BifrostIslandOverlayService.OverlayPayload.FileReceived -> {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .background(ElectricCyan.copy(alpha = 0.16f), RoundedCornerShape(6.dp))
                                .padding(horizontal = 6.dp, vertical = 3.dp),
                        ) {
                            Text(
                                text = "SAVED",
                                color = ElectricCyan,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = current.title,
                                color = Color(0xFFFAFAFA),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = "From ${current.device} · Downloads/Bifrost",
                                color = Color(0xFFA1A1AA),
                                fontSize = 10.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
    }
}
