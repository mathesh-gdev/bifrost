// SPDX-License-Identifier: GPL-3.0-or-later
package app.bifrost.services.client

import app.bifrost.services.ServiceStatus
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BifrostServiceClientTest {
    @Test
    fun pinnedServiceCertificatesAreValidSha256Digests() {
        assertTrue(BifrostServiceContract.TRUSTED_SERVICE_CERT_SHA256.isNotEmpty())
        for (digestHex in BifrostServiceContract.TRUSTED_SERVICE_CERT_SHA256) {
            val bytes = BifrostServiceClient.decodeSha256Hex(digestHex)
            assertNotNull("Expected valid 32-byte SHA-256 hex digest for $digestHex", bytes)
            assertEquals(32, bytes!!.size)
        }
    }

    @Test
    fun decodeSha256HexNormalizesCaseAndColonsAndRejectsInvalid() {
        val raw = "E055B7E6A622168DA36E7B9F730369C8F140E5BA87DF1E16F31FD754434EEA0D"
        val colons = "e0:55:b7:e6:a6:22:16:8d:a3:6e:7b:9f:73:03:69:c8:f1:40:e5:ba:87:df:1e:16:f3:1f:d7:54:43:4e:ea:0d"
        val decodedRaw = BifrostServiceClient.decodeSha256Hex(raw)
        val decodedColons = BifrostServiceClient.decodeSha256Hex(colons)
        assertNotNull(decodedRaw)
        assertArrayEquals(decodedRaw, decodedColons)
        assertNull(BifrostServiceClient.decodeSha256Hex(""))
        assertNull(BifrostServiceClient.decodeSha256Hex("abcd"))
        assertNull(BifrostServiceClient.decodeSha256Hex("g".repeat(64)))
    }

    @Test
    fun matchesAnyDigestRequiresExactMatch() {
        val allowed = BifrostServiceContract.TRUSTED_SERVICE_CERT_SHA256.mapNotNull(BifrostServiceClient::decodeSha256Hex)
        val matching = BifrostServiceClient.decodeSha256Hex("e055b7e6a622168da36e7b9f730369c8f140e5ba87df1e16f31fd754434eea0d")!!
        val bogus = ByteArray(32) { 0x42 }
        assertTrue(BifrostServiceClient.matchesAnyDigest(matching, allowed))
        assertFalse(BifrostServiceClient.matchesAnyDigest(bogus, allowed))
        assertFalse(BifrostServiceClient.matchesAnyDigest(matching, emptyList()))
    }

    @Test
    fun uninstallPackageLimitsRejectBifrostAndMalformedPackages() {
        assertEquals("sn.bifrost.services", BifrostServiceContract.SERVICE_PACKAGE)
        assertEquals("sn.bifrost.services.ACTION_BIND", BifrostServiceContract.ACTION_BIND)
        assertEquals("sn.bifrost.services.ACTION_SETTINGS", BifrostServiceContract.ACTION_SETTINGS)
        assertTrue(BifrostServiceContract.isAllowedUninstallPackage("com.example.app", "app.bifrost"))
        assertTrue(BifrostServiceContract.isAllowedUninstallPackage("org.Some_App.v2", "app.bifrost"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("app.bifrost", "app.bifrost"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("app.bifrost.dev", "app.bifrost"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("app.bifrost.services", "app.bifrost"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("sn.bifrost.services", "app.bifrost"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("sn.bifrost.services.dev", "app.bifrost"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("com.custom.fork", "com.custom.fork"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("com.example.app; reboot"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("--user 0 com.example.app"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage("com"))
        assertFalse(BifrostServiceContract.isAllowedUninstallPackage(""))
    }

    @Test
    fun backgroundLaunchAndProvisioningRestrictPackageAndActivity() {
        val allowed = setOf("app.bifrost", "app.bifrost.dev")
        val pcStart = BifrostServiceContract.ALLOWED_BACKGROUND_ACTIVITY
        assertTrue(BifrostServiceContract.isAllowedBackgroundLaunch("app.bifrost", pcStart, allowed))
        assertTrue(BifrostServiceContract.isAllowedBackgroundLaunch("app.bifrost.dev", pcStart, allowed))
        assertFalse(BifrostServiceContract.isAllowedBackgroundLaunch("app.bifrost", "app.bifrost.android.MainActivity", allowed))
        assertFalse(BifrostServiceContract.isAllowedBackgroundLaunch("com.other.app", pcStart, allowed))
        assertFalse(BifrostServiceContract.isAllowedBackgroundLaunch("app.bifrost", "", allowed))

        assertTrue(BifrostServiceContract.isAllowedProvisionPackage("app.bifrost", allowed))
        assertFalse(BifrostServiceContract.isAllowedProvisionPackage("com.other.app", allowed))
        assertFalse(BifrostServiceContract.isAllowedProvisionPackage("invalid", allowed))
    }

    @Test
    fun displayPointerBrightnessAndShellCommandsEnforceHelperLimits() {
        assertTrue(BifrostServiceContract.isAllowedBrightness(0))
        assertTrue(BifrostServiceContract.isAllowedBrightness(255))
        assertFalse(BifrostServiceContract.isAllowedBrightness(-1))
        assertFalse(BifrostServiceContract.isAllowedBrightness(256))

        assertTrue(BifrostServiceContract.isAllowedDisplayRequest(1080, 1920, 320, 8_000_000, 60, "h264"))
        assertFalse(BifrostServiceContract.isAllowedDisplayRequest(8, 1920, 320, 8_000_000, 60, "h264"))
        assertFalse(BifrostServiceContract.isAllowedDisplayRequest(1080, 1920, 50, 8_000_000, 60, "h264"))
        assertFalse(BifrostServiceContract.isAllowedDisplayRequest(1080, 1920, 320, 0, 60, "h264"))
        assertFalse(BifrostServiceContract.isAllowedDisplayRequest(1080, 1920, 320, 8_000_000, 60, "vp9"))

        assertTrue(BifrostServiceContract.isAllowedPointerStart("left", 0.5f))
        assertTrue(BifrostServiceContract.isAllowedPointerStart("right", 0.0f))
        assertFalse(BifrostServiceContract.isAllowedPointerStart("top", 0.5f))
        assertFalse(BifrostServiceContract.isAllowedPointerStart("left", Float.NaN))

        val allowed = setOf("app.bifrost", "app.bifrost.dev")
        assertTrue(BifrostServiceContract.isAllowedShellCommand("svc wifi enable", allowed))
        assertTrue(BifrostServiceContract.isAllowedShellCommand("settings put system screen_brightness 128", allowed))
        assertTrue(BifrostServiceContract.isAllowedShellCommand("pm uninstall com.example.app", allowed))
        assertTrue(
            BifrostServiceContract.isAllowedShellCommand(
                "am start -n app.bifrost/${BifrostServiceContract.ALLOWED_BACKGROUND_ACTIVITY}",
                allowed,
            ),
        )
        assertFalse(BifrostServiceContract.isAllowedShellCommand("pm uninstall app.bifrost", allowed))
        assertFalse(BifrostServiceContract.isAllowedShellCommand("pm uninstall app.bifrost.dev", allowed))
        assertFalse(BifrostServiceContract.isAllowedShellCommand("am start -n app.bifrost/.MainActivity", allowed))
        assertFalse(BifrostServiceContract.isAllowedShellCommand("am start -n com.example/.MainActivity", allowed))
        assertFalse(BifrostServiceContract.isAllowedShellCommand("reboot", allowed))
    }

    @Test
    fun apiVersionHandshakeRejectsUnknownAndMismatchedVersions() {
        assertTrue(BifrostServiceContract.isSupportedApiVersion(BifrostServiceContract.API_VERSION))
        assertFalse(BifrostServiceContract.isSupportedApiVersion(0))
        assertFalse(BifrostServiceContract.isSupportedApiVersion(-1))
        assertFalse(BifrostServiceContract.isSupportedApiVersion(BifrostServiceContract.API_VERSION + 1))

        fun status(version: Int, enabled: Boolean = true, authorized: Boolean = true) = ServiceStatus(
            apiVersion = version,
            serviceEnabled = enabled,
            callerAuthorized = authorized,
            privilegedApp = true,
            capabilities = 0L,
            callAudioSupported = false,
            uhidAvailable = true,
            virtualDeviceSupported = true,
        )

        assertNull(
            BifrostServiceClient.handshakeRejectionReason(
                BifrostServiceContract.API_VERSION,
                status(BifrostServiceContract.API_VERSION),
            ),
        )
        assertNotNull(BifrostServiceClient.handshakeRejectionReason(0, status(1)))
        assertNotNull(BifrostServiceClient.handshakeRejectionReason(2, status(2)))
        assertNotNull(BifrostServiceClient.handshakeRejectionReason(1, status(2)))
        assertNotNull(BifrostServiceClient.handshakeRejectionReason(1, null))
        assertEquals(
            "service disabled",
            BifrostServiceClient.handshakeRejectionReason(1, status(1, enabled = false)),
        )
        assertEquals(
            "caller not authorized",
            BifrostServiceClient.handshakeRejectionReason(1, status(1, authorized = false)),
        )
    }
}
