// SPDX-License-Identifier: GPL-3.0-or-later
package app.bifrost.android.core

import app.bifrost.android.unlock.LinuxUnlockKeys
import app.bifrost.android.unlock.UnlockKeys
import app.bifrost.android.unlock.UnlockPrompts
import app.bifrost.core.LinuxUnlockAttempt
import app.bifrost.core.UnlockRefusal
import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import app.bifrost.android.calls.PhoneCalls
import app.bifrost.android.camera.ContinuityCameraRequests
import app.bifrost.android.clipboard.PhoneClipboard
import app.bifrost.android.contacts.PhoneContacts
import app.bifrost.android.notifications.NotificationListener
import app.bifrost.android.media.PhoneMedia
import app.bifrost.android.elevated.Elevated
import app.bifrost.android.mirror.AppWindows
import app.bifrost.android.mirror.InputService
import app.bifrost.android.mirror.MirrorRequest
import app.bifrost.android.mirror.MirrorRequests
import app.bifrost.android.mirror.MirrorService
import app.bifrost.android.mirror.PcSoundVolume
import app.bifrost.android.sms.PhoneSms
import app.bifrost.android.sms.SmsNotificationMatch
import app.bifrost.android.toggles.PhoneToggles
import app.bifrost.android.webcam.WebcamRequest
import app.bifrost.android.webcam.WebcamRequests
import app.bifrost.android.webcam.WebcamService
import app.bifrost.core.CallCommand
import app.bifrost.core.CallLogEntry
import app.bifrost.core.Contact
import app.bifrost.core.SmsAttachment
import app.bifrost.core.SmsMessage
import app.bifrost.core.SmsPartData
import app.bifrost.core.SmsThread
import app.bifrost.core.MediaAction
import app.bifrost.core.MirrorInputEvent
import app.bifrost.core.MirrorOptions
import app.bifrost.core.PhoneApp
import app.bifrost.core.PhoneToggleValue
import app.bifrost.core.NotificationFailure
import app.bifrost.core.Platform
import app.bifrost.core.PointerPosition
import app.bifrost.core.PointerScreen
import app.bifrost.core.TaskNotify
import app.bifrost.core.WebcamOptions

/**
 * What the core asks of the phone: ring it, and act on its notifications
 * for a PC (dismiss, reply, run an action).
 */
/** How long the owner has to agree to enrolling, and to an unlock (inside the core's 90 s and 30 s). */
private const val ENROLL_WAIT_MS = 85_000L
private const val UNLOCK_WAIT_MS = 28_000L

internal class PhonePlatform(
    context: Context,
    private val ringer: Ringer,
    private val media: PhoneMedia,
    /** Shows a link a PC sent: (PC's ID, link) → shown. */
    private val onLink: (String, String) -> Boolean,
    /** Shows a PC's Play on phone offer: (PC's ID, player, title) → shown. */
    private val onWatch: (String, String, String?, app.bifrost.core.WatchFileOffer?) -> Boolean,
    /** Asks the user to start the microphone for a PC: PC's ID → asked. */
    private val onMic: (String) -> Boolean,
    /** The PC stopped asking for (or listening to) the microphone: PC's ID. */
    private val onMicStop: (String) -> Unit,
    /** Shows or updates a watched task from a PC: (PC's ID, task) → shown. */
    private val onTask: (String, TaskNotify) -> Boolean,
    /** The phone's calls (created after this). */
    private val calls: () -> PhoneCalls,
    /** Calls in other apps, from their notifications (created after this). */
    private val appCalls: () -> app.bifrost.android.calls.AppCalls,
    /** The phone's contacts (created after this). */
    private val contacts: () -> PhoneContacts,
    /** The phone's texts (created after this). */
    private val sms: () -> PhoneSms,
    /** The phone's quick settings (created after this). */
    private val toggles: () -> PhoneToggles,
    /** Asks the user to share the screen with a PC: (PC's ID, request) → asked. */
    private val onMirror: (String, MirrorRequest) -> Boolean,
    /** Asks the user to stream the camera as a webcam to a PC: (PC's ID, request) → asked. */
    private val onWebcam: (String, WebcamRequest) -> Boolean,
    /** Apps in windows of their own on PCs (Elevated). */
    private val appWindows: AppWindows,
    /** Resolves a paired PC's display name by ID. */
    private val nameOf: (String) -> String = { "" },
    /** Notifies when a PC starts or stops typing on this phone without mirroring. */
    private val onKeyboardFromPc: (String, Boolean) -> Unit = { _, _ -> },
) : Platform {
    private val context = context.applicationContext
    private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())

    override fun startRinging() = ringer.startRinging()

    override fun stopRinging() = ringer.stopRinging()

    override fun setClipboard(text: String): Boolean = PhoneClipboard.write(context, text)

    override fun setClipboardPrivate(text: String): Boolean = PhoneClipboard.writeSensitive(context, text)

    override fun clearClipboardPrivate(text: String) = PhoneClipboard.clearSensitive(context, text)

    override fun setClipboardRich(text: String, html: String?, rtf: String?): Boolean =
        PhoneClipboard.write(context, text, html)

    override fun setClipboardImage(mime: String, bytes: ByteArray): Boolean =
        PhoneClipboard.writeImage(context, mime, bytes)

    override fun mediaCommand(player: String, action: MediaAction, position: ULong?) =
        media.command(player, action, position)

    override fun adbMayBeConnected(): Boolean = app.bifrost.android.usb.AdbState.mayBeConnected(context)

    override fun openLink(fromId: String, url: String): Boolean = onLink(fromId, url)

    override fun watchOffered(
        fromId: String,
        player: String,
        title: String?,
        file: app.bifrost.core.WatchFileOffer?,
    ): Boolean = onWatch(fromId, player, title, file)

    override fun taskNotify(fromId: String, task: TaskNotify): Boolean = onTask(fromId, task)

    override fun callCommand(id: String, command: CallCommand): Boolean =
        appCalls().command(id, command) ?: calls().command(id, command)

    override fun callLog(before: Long?, limit: UInt): List<CallLogEntry> =
        calls().callLog(before, limit.toInt())

    override fun callDial(number: String): Boolean = calls().dial(number)

    override fun callSims(): List<app.bifrost.core.CallSim> = calls().sims()

    override fun callDialOn(number: String, sim: String): Boolean = calls().dialOn(number, sim)

    override fun diagFacts(): app.bifrost.core.ReportDevice? =
        runCatching { app.bifrost.android.diag.Reports.phone(context) }.getOrNull()

    override fun contacts(query: String?, offset: UInt, limit: UInt): List<Contact> =
        contacts().list(query, offset.toInt(), limit.toInt())

    /**
     * A PC asked to uninstall [pkg] (D349): through Elevated, never Bifrost
     * itself. True once Android no longer has it (checked for 8 s, since the
     * helper runs the command on its own).
     */
    override fun appUninstallRequested(pcId: String, pkg: String): Boolean {
        if (!app.bifrost.services.client.BifrostServiceContract.isAllowedUninstallPackage(pkg, context.packageName) ||
            !Elevated.hasCapability(app.bifrost.services.client.BifrostServiceContract.CAP_UNINSTALL_PACKAGES)
        ) {
            return false
        }
        if (!Elevated.runCommand("pm uninstall $pkg")) return false
        repeat(32) {
            val installed = runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    context.packageManager.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0))
                } else {
                    @Suppress("DEPRECATION")
                    context.packageManager.getPackageInfo(pkg, 0)
                }
            }.isSuccess
            if (!installed) return true
            Thread.sleep(250)
        }
        return false
    }

    override fun mirrorRequested(pcId: String, options: MirrorOptions): Boolean =
        if (options.app != null) {
            appWindows.open(pcId, options)
        } else {
            // Kept within what the encoder can take: a zero or huge value from
            // the PC would only make this mirroring fail to start.
            val request = MirrorRequest(
                pcId,
                options.maxSize.coerceIn(320u, 4096u).toInt(),
                options.fps.coerceIn(1u, 120u).toInt(),
                options.bitrate.coerceIn(500_000u, 50_000_000u).toInt(),
                options.audio,
                options.stayAwake,
                options.screenOff,
                options.soundOnly,
            )
            // Elevated shares at once, unless the user wants this PC to ask each time.
            val ask = app.bifrost.android.mirror.MirrorAsk.isOn(context, pcId)
            if (Elevated.running && !ask && MirrorService.startElevated(context, request)) {
                true
            } else {
                onMirror(pcId, request)
            }
        }

    override fun mirrorPowerRequested(pcId: String, stayAwake: Boolean, screenOff: Boolean) {
        MirrorService.setPower(pcId, stayAwake, screenOff)
        appWindows.setPower(pcId, stayAwake, screenOff)
    }

    override fun mirrorSoundRequested(pcId: String, on: Boolean) = MirrorService.setSound(pcId, on)

    override fun mirrorVolumeChanged(pcId: String, level: UByte) = PcSoundVolume.fromPc(context, pcId, level.toInt())

    override fun mirrorRotateRequested(pcId: String, landscape: Boolean) = MirrorService.rotate(pcId, landscape)

    override fun mirrorStopRequested(pcId: String, session: UInt) {
        if (session != SCREEN) return appWindows.close(pcId, session)
        onKeyboardFromPc(pcId, false)
        MirrorRequests.dismiss(context, pcId)
        MirrorService.stop(pcId)
    }

    override fun mirrorKeyframeRequested(pcId: String, session: UInt) =
        if (session == SCREEN) MirrorService.keyframe(pcId) else appWindows.keyframe(pcId, session)

    override fun mirrorResizeRequested(pcId: String, session: UInt, width: UInt, height: UInt, zoom: UInt) {
        if (session != SCREEN) appWindows.resize(pcId, session, width.toInt(), height.toInt(), zoom.toInt())
    }

    // The PC's mouse over the edge of its screen (#107): a pointer of the
    // phone's own, moved by a virtual mouse the Elevated helper adds.
    override fun pointerEnter(pcId: String, edge: String, y: Float): PointerScreen? {
        if (edge != "left" && edge != "right") return null
        val info = Elevated.pointerStart(edge, y) ?: return null
        return PointerScreen(info.width.toUInt(), info.height.toUInt(), info.scale)
    }

    override fun pointerMove(pcId: String, dx: Int, dy: Int, buttons: UByte, wheel: Byte) {
        Elevated.pointerMove(dx, dy, buttons.toInt(), wheel.toInt())
    }

    override fun pointerWhere(pcId: String): PointerPosition? =
        Elevated.pointerWhere()?.let { (x, y) -> PointerPosition(x, y) }

    override fun pointerLeave(pcId: String) {
        Elevated.pointerStop()
    }

    // Another phone using this tablet as its touchpad and keyboard target (#651);
    // the core lets in only a device this one allowed.
    override fun deviceInput(peer: String, input: app.bifrost.core.DeviceInput): Boolean =
        app.bifrost.android.elevated.DeviceControl.handle(input)

    // Real events when Elevated runs; gestures through the accessibility service otherwise.
    override fun mirrorInput(pcId: String, session: UInt, input: MirrorInputEvent) {
        lastMirrorInput = pcId to session
        // Send needs the accessibility service. Without it, it's a plain Enter.
        var effectiveInput = input
        if (input is MirrorInputEvent.Key && input.key == "send") {
            // An app window's box is on that window's display, not the screen's (#220).
            val display = if (session == SCREEN) null else appWindows.displayOf(pcId, session)
            if ((session == SCREEN || display != null) && InputService.pressSend(display)) return
            effectiveInput = MirrorInputEvent.Key("enter")
        }
        if (session != SCREEN) return appWindows.input(pcId, session, effectiveInput)
        if (effectiveInput is MirrorInputEvent.Key) {
            when (effectiveInput.key) {
                "keyboard_on" -> {
                    onKeyboardFromPc(pcId, true)
                    return
                }
                "keyboard_off" -> {
                    onKeyboardFromPc(pcId, false)
                    return
                }
            }
        }
        if (effectiveInput is MirrorInputEvent.Text && effectiveInput.text.any { it.code > 127 } && InputService.running) {
            InputService.handle(effectiveInput)
            return
        }
        if (!Elevated.handle(effectiveInput)) InputService.handle(effectiveInput)
    }

    override fun webcamRequested(pcId: String, options: WebcamOptions): Boolean {
        val request = WebcamRequest(
            pcId = pcId,
            width = options.width.toInt(),
            height = options.height.toInt(),
            fps = options.fps.toInt(),
            bitrate = options.bitrate.toInt(),
            camera = options.camera,
        )
        return onWebcam(pcId, request)
    }

    override fun micRequested(pcId: String): Boolean = onMic(pcId)

    // ---- Unlock the PC with this phone (ADR 0009) ----

    override fun unlockWrap(pc: String, pcName: String, userName: String, user: String, key: ByteArray): ByteArray {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !UnlockKeys.supported(context)) {
            throw UnlockRefusal.Unsupported()
        }
        val cipher = runCatching { UnlockKeys.newWrapCipher(pc, user) }.getOrElse { throw UnlockRefusal.Unsupported() }
        val authorized = UnlockPrompts.ask(context, pcName, userName, enroll = true, cipher, ENROLL_WAIT_MS)
        if (authorized == null) {
            UnlockKeys.forget(pc, user)
            throw UnlockRefusal.Declined()
        }
        return runCatching { UnlockKeys.wrapped(authorized, authorized.doFinal(key)) }
            .getOrElse { throw UnlockRefusal.Declined() }
    }

    override fun unlockUnwrap(pc: String, pcName: String, userName: String, user: String, wrapped: ByteArray): ByteArray {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) throw UnlockRefusal.Unsupported()
        val cipher = try {
            UnlockKeys.unwrapCipher(pc, user, wrapped)
        } catch (_: UnlockKeys.KeyGone) {
            throw UnlockRefusal.KeyGone()
        }
        val authorized = UnlockPrompts.ask(context, pcName, userName, enroll = false, cipher, UNLOCK_WAIT_MS)
            ?: throw UnlockRefusal.Declined()
        // A key that doesn't decrypt it (a changed copy on the PC) gives nothing back.
        return runCatching { authorized.doFinal(UnlockKeys.ciphertext(wrapped)) }
            .getOrElse { throw UnlockRefusal.KeyGone() }
    }

    override fun unlockForget(pc: String, user: String?) = UnlockKeys.forget(pc, user)

    override fun linuxUnlockEnroll(
        pc: String,
        pcName: String,
        userName: String,
        uid: UInt,
        timeoutMs: ULong,
        attempt: LinuxUnlockAttempt,
    ): ByteArray {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !UnlockKeys.supported(context)) {
            throw UnlockRefusal.Unsupported()
        }
        val waitMs = timeoutMs.coerceAtMost(ENROLL_WAIT_MS.toULong()).toLong()
        return LinuxUnlockKeys.enroll(context, pc, pcName, userName, uid, waitMs, attempt)
    }

    override fun linuxUnlockSign(pc: String, uid: UInt, transcript: ByteArray, attempt: LinuxUnlockAttempt): ByteArray {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) throw UnlockRefusal.Unsupported()
        return LinuxUnlockKeys.sign(context, pc, uid, transcript, UNLOCK_WAIT_MS, attempt)
    }

    override fun linuxUnlockForget(pc: String, uid: UInt?) = LinuxUnlockKeys.forget(context, pc, uid)

    override fun micStopRequested(pcId: String) {
        onMicStop(pcId)
        app.bifrost.android.mic.MicService.stop(context, pcId)
    }

    override fun callAudioRequested(pcId: String, callId: String): Boolean =
        app.bifrost.android.calls.CallAudioService.start(context, pcId)

    override fun callAudioStopRequested(pcId: String) =
        app.bifrost.android.calls.CallAudioService.stop(pcId)

    override fun webcamStopRequested(pcId: String) {
        WebcamRequests.dismiss(context, pcId)
        WebcamService.stopForPc(context, pcId)
    }

    override fun webcamKeyframeRequested(pcId: String) =
        WebcamService.keyframe(pcId)

    override fun cameraCaptureRequested(pcId: String, requestId: String, mode: String): Boolean {
        // In the background with notifications off, the camera screen can't be shown or
        // offered: say no now rather than let the PC wait out its request.
        val inFront = androidx.lifecycle.ProcessLifecycleOwner.get().lifecycle.currentState
            .isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)
        val canNotify = androidx.core.content.ContextCompat.checkSelfPermission(
            context,
            android.Manifest.permission.POST_NOTIFICATIONS,
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!inFront && !canNotify) return false
        val pcName = nameOf(pcId)
        mainHandler.post { ContinuityCameraRequests.show(context, pcId, requestId, mode, pcName) }
        return true
    }

    override fun cameraCaptureCancelled(pcId: String, requestId: String) {
        mainHandler.post { ContinuityCameraRequests.cancelFromPc(context, pcId, requestId) }
    }

    override fun phoneApps(): List<PhoneApp> = AppWindows.list(context)

    override fun smsThreads(limit: UInt): List<SmsThread> = sms().threads(limit.toInt())

    override fun smsMessages(thread: String, before: Long?, limit: UInt): List<SmsMessage> =
        sms().messages(thread, before, limit.toInt())

    override fun smsSend(to: List<String>, body: String): Boolean = sms().send(to, body)

    override fun sendSmsWithAttachments(to: List<String>, body: String, attachments: List<SmsAttachment>): Boolean =
        sms().send(to, body, attachments)

    override fun smsSims(): List<app.bifrost.core.CallSim> = sms().sims()

    override fun smsSendOn(to: List<String>, body: String, attachments: List<SmsAttachment>, sim: String): Boolean =
        sms().send(to, body, attachments, sim)

    /**
     * Marks a conversation read the way its messaging app does: by its notification's
     * "Mark as read" button, which updates the app's own state (writing the phone's messages
     * alone doesn't, and the notification stays) and takes the notification away. A notification
     * without one is dismissed. With Elevated, the messages are also marked in the phone's
     * database. True when any of it was done.
     */
    override fun smsMarkRead(thread: String): Boolean {
        val id = thread.toLongOrNull() ?: return false
        val inApp = markReadInApp(id)
        val inMessages = Elevated.markSmsRead(id)
        return inApp || inMessages
    }

    private fun markReadInApp(thread: Long): Boolean {
        val listener = NotificationListener.instance ?: return false
        val people = sms().peopleOf(thread).ifEmpty { return false }
        // Only the texting app's own: a chat app's conversation with the same person isn't this one.
        val smsApp = android.provider.Telephony.Sms.getDefaultSmsPackage(context) ?: return false
        var done = false
        for (sbn in listener.active()) {
            if (sbn.packageName != smsApp) continue
            val n = sbn.notification
            if (n.category != Notification.CATEGORY_MESSAGE) continue
            val title = n.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: continue
            if (!SmsNotificationMatch.titleMatches(title, people)) continue
            val button = n.actions.orEmpty().firstOrNull { action ->
                action.actionIntent != null &&
                    SmsNotificationMatch.marksRead(
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) action.semanticAction else 0,
                        action.title,
                        MARK_AS_READ,
                    )
            }
            Log.i(TAG, "marking ${sbn.packageName}'s conversation read ${if (button != null) "with its button" else "by dismissing it"}")
            done = runCatching {
                if (button != null) {
                    button.actionIntent.send(context, 0, Intent(), null, null, null, app.bifrost.android.notifications.ActionStarts.options())
                } else {
                    listener.dismiss(sbn.key)
                }
            }.isSuccess || done
        }
        return done
    }

    override fun smsPart(id: String): SmsPartData? = sms().part(id)

    override fun setPhoneToggle(id: String, value: PhoneToggleValue): Boolean =
        toggles().set(id, value)

    override fun dismissNotification(key: String) {
        val listener = NotificationListener.instance ?: throw NotificationFailure.Unsupported()
        listener.dismiss(key)
    }

    override fun runNotificationAction(key: String, action: String, reply: String?) {
        val listener = NotificationListener.instance ?: throw NotificationFailure.Unsupported()
        val sbn = listener.find(key) ?: throw NotificationFailure.NotFound()
        val target = action.toIntOrNull()?.let { sbn.notification.actions?.getOrNull(it) }
            ?: throw NotificationFailure.NotFound()
        val intent = target.actionIntent ?: throw NotificationFailure.NotFound()

        // A reply goes to the app the way the notification shade sends it:
        // the text as the result of the action's free-form input.
        val fillIn = Intent()
        if (reply != null) {
            val inputs = target.remoteInputs.orEmpty().filter { it.allowFreeFormInput }
            if (inputs.isEmpty()) throw NotificationFailure.NotFound()
            val results = Bundle().apply { inputs.forEach { putCharSequence(it.resultKey, reply) } }
            RemoteInput.addResultsToIntent(inputs.toTypedArray(), fillIn, results)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                RemoteInput.setResultsSource(fillIn, RemoteInput.SOURCE_FREE_FORM_INPUT)
            }
        }
        try {
            intent.send(context, 0, fillIn, null, null, null, app.bifrost.android.notifications.ActionStarts.options())
        } catch (e: PendingIntent.CanceledException) {
            throw NotificationFailure.NotFound()
        }
    }

    companion object {
        /** Which PC and mirroring sent the last taps and keys, for telling it they were refused. */
        @Volatile var lastMirrorInput: Pair<String, UInt>? = null

        private const val TAG = "PhonePlatform"

        /** Android's own kind for a "Mark as read" button (API 28). */
        private const val MARK_AS_READ = 2

        /** The phone's own screen's mirroring session. */
        private const val SCREEN = 0u

        /** An Android package name, as the core checks it too. */
        private val PACKAGE = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")
    }
}
