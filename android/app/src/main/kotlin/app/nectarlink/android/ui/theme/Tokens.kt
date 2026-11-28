// SPDX-License-Identifier: GPL-3.0-or-later
// Generated from docs/design/tokens.json by `cargo xtask tokens`. Do not edit.
package app.nectarlink.android.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

/** Material color roles of one theme variant. */
@Immutable
data class Palette(
    val primary: Color,
    val onPrimary: Color,
    val primaryContainer: Color,
    val onPrimaryContainer: Color,
    val secondaryContainer: Color,
    val onSecondaryContainer: Color,
    val surface: Color,
    val surfaceContainerLow: Color,
    val surfaceContainer: Color,
    val surfaceContainerHigh: Color,
    val surfaceContainerHighest: Color,
    val onSurface: Color,
    val onSurfaceVariant: Color,
    val outline: Color,
    val outlineVariant: Color,
)

/** A Bloom color preset: its seed swatch and light and dark palettes. */
@Immutable
data class Seed(val color: Color, val light: Palette, val dark: Palette)

object Tokens {
    const val DEFAULT_SEED = "cyan"

    val bloomSeeds: Map<String, Seed> = linkedMapOf(
        "black" to Seed(
            color = Color(0xFF09090B),
            light = Palette(
                primary = Color(0xFF09090B),
                onPrimary = Color(0xFFFFFFFF),
                primaryContainer = Color(0xFFE4E4E7),
                onPrimaryContainer = Color(0xFF09090B),
                secondaryContainer = Color(0xFFE4E4E7),
                onSecondaryContainer = Color(0xFF18181B),
                surface = Color(0xFFFAFAFA),
                surfaceContainerLow = Color(0xFFF4F4F5),
                surfaceContainer = Color(0xFFEFEFF2),
                surfaceContainerHigh = Color(0xFFE4E4E7),
                surfaceContainerHighest = Color(0xFFD4D4D8),
                onSurface = Color(0xFF09090B),
                onSurfaceVariant = Color(0xFF52525B),
                outline = Color(0xFF71717A),
                outlineVariant = Color(0xFFD4D4D8),
            ),
            dark = Palette(
                primary = Color(0xFF22D3EE),
                onPrimary = Color(0xFF09090B),
                primaryContainer = Color(0xFF164E63),
                onPrimaryContainer = Color(0xFFCFFAFE),
                secondaryContainer = Color(0xFF18181B),
                onSecondaryContainer = Color(0xFFF4F4F5),
                surface = Color(0xFF09090B),
                surfaceContainerLow = Color(0xFF060608),
                surfaceContainer = Color(0xFF121216),
                surfaceContainerHigh = Color(0xFF1A1A20),
                surfaceContainerHighest = Color(0xFF24242C),
                onSurface = Color(0xFFFAFAFA),
                onSurfaceVariant = Color(0xFFA1A1AA),
                outline = Color(0xFF52525B),
                outlineVariant = Color(0xFF27272A),
            ),
        ),
        "cyan" to Seed(
            color = Color(0xFF22D3EE),
            light = Palette(
                primary = Color(0xFF0891B2),
                onPrimary = Color(0xFFFFFFFF),
                primaryContainer = Color(0xFFCFFAFE),
                onPrimaryContainer = Color(0xFF083344),
                secondaryContainer = Color(0xFFE0F2FE),
                onSecondaryContainer = Color(0xFF0C4A6E),
                surface = Color(0xFFF8FAFC),
                surfaceContainerLow = Color(0xFFF1F5F9),
                surfaceContainer = Color(0xFFE2E8F0),
                surfaceContainerHigh = Color(0xFFCBD5E1),
                surfaceContainerHighest = Color(0xFF94A3B8),
                onSurface = Color(0xFF09090B),
                onSurfaceVariant = Color(0xFF475569),
                outline = Color(0xFF64748B),
                outlineVariant = Color(0xFFCBD5E1),
            ),
            dark = Palette(
                primary = Color(0xFF22D3EE),
                onPrimary = Color(0xFF09090B),
                primaryContainer = Color(0xFF164E63),
                onPrimaryContainer = Color(0xFFCFFAFE),
                secondaryContainer = Color(0xFF1E293B),
                onSecondaryContainer = Color(0xFFE2E8F0),
                surface = Color(0xFF09090B),
                surfaceContainerLow = Color(0xFF060608),
                surfaceContainer = Color(0xFF121216),
                surfaceContainerHigh = Color(0xFF1B1B22),
                surfaceContainerHighest = Color(0xFF272730),
                onSurface = Color(0xFFFAFAFA),
                onSurfaceVariant = Color(0xFFA1A1AA),
                outline = Color(0xFF71717A),
                outlineVariant = Color(0xFF27272A),
            ),
        ),
        "honey" to Seed(
            color = Color(0xFFB7791F),
            light = Palette(
                primary = Color(0xFF8A5100),
                onPrimary = Color(0xFFFFFFFF),
                primaryContainer = Color(0xFFFFDDB8),
                onPrimaryContainer = Color(0xFF2C1600),
                secondaryContainer = Color(0xFFF3E0CB),
                onSecondaryContainer = Color(0xFF261A0C),
                surface = Color(0xFFFFF8F3),
                surfaceContainerLow = Color(0xFFFBF2EB),
                surfaceContainer = Color(0xFFF5ECE4),
                surfaceContainerHigh = Color(0xFFEFE6DE),
                surfaceContainerHighest = Color(0xFFE9E1D9),
                onSurface = Color(0xFF1F1B16),
                onSurfaceVariant = Color(0xFF51453A),
                outline = Color(0xFF837468),
                outlineVariant = Color(0xFFD5C3B5),
            ),
            dark = Palette(
                primary = Color(0xFFFFB95F),
                onPrimary = Color(0xFF4A2800),
                primaryContainer = Color(0xFF693C00),
                onPrimaryContainer = Color(0xFFFFDDB8),
                secondaryContainer = Color(0xFF574330),
                onSecondaryContainer = Color(0xFFF3E0CB),
                surface = Color(0xFF17130E),
                surfaceContainerLow = Color(0xFF120E0A),
                surfaceContainer = Color(0xFF241F1A),
                surfaceContainerHigh = Color(0xFF2E2924),
                surfaceContainerHighest = Color(0xFF39342E),
                onSurface = Color(0xFFEBE1D9),
                onSurfaceVariant = Color(0xFFD5C3B5),
                outline = Color(0xFF9E8E81),
                outlineVariant = Color(0xFF51453A),
            ),
        ),
        "lavender" to Seed(
            color = Color(0xFF7E6AA8),
            light = Palette(
                primary = Color(0xFF65558F),
                onPrimary = Color(0xFFFFFFFF),
                primaryContainer = Color(0xFFE9DDFF),
                onPrimaryContainer = Color(0xFF201047),
                secondaryContainer = Color(0xFFE8DEF8),
                onSecondaryContainer = Color(0xFF1D192B),
                surface = Color(0xFFFDF7FF),
                surfaceContainerLow = Color(0xFFF7F2FA),
                surfaceContainer = Color(0xFFF2ECF4),
                surfaceContainerHigh = Color(0xFFECE6EE),
                surfaceContainerHighest = Color(0xFFE6E0E9),
                onSurface = Color(0xFF1D1B20),
                onSurfaceVariant = Color(0xFF49454E),
                outline = Color(0xFF7A757F),
                outlineVariant = Color(0xFFCAC4CF),
            ),
            dark = Palette(
                primary = Color(0xFFCFBDFE),
                onPrimary = Color(0xFF36275D),
                primaryContainer = Color(0xFF4D3D75),
                onPrimaryContainer = Color(0xFFE9DDFF),
                secondaryContainer = Color(0xFF4A4458),
                onSecondaryContainer = Color(0xFFE8DEF8),
                surface = Color(0xFF141218),
                surfaceContainerLow = Color(0xFF0F0D13),
                surfaceContainer = Color(0xFF211F24),
                surfaceContainerHigh = Color(0xFF2B292F),
                surfaceContainerHighest = Color(0xFF36343A),
                onSurface = Color(0xFFE6E0E9),
                onSurfaceVariant = Color(0xFFCAC4CF),
                outline = Color(0xFF948F99),
                outlineVariant = Color(0xFF49454E),
            ),
        ),
        "ocean" to Seed(
            color = Color(0xFF3D7DA8),
            light = Palette(
                primary = Color(0xFF2F628C),
                onPrimary = Color(0xFFFFFFFF),
                primaryContainer = Color(0xFFCEE5FF),
                onPrimaryContainer = Color(0xFF001D33),
                secondaryContainer = Color(0xFFD5E4F7),
                onSecondaryContainer = Color(0xFF0E1D2A),
                surface = Color(0xFFF7F9FF),
                surfaceContainerLow = Color(0xFFF1F4FA),
                surfaceContainer = Color(0xFFECEEF4),
                surfaceContainerHigh = Color(0xFFE6E8EE),
                surfaceContainerHighest = Color(0xFFE0E2E8),
                onSurface = Color(0xFF181C20),
                onSurfaceVariant = Color(0xFF42474E),
                outline = Color(0xFF72777F),
                outlineVariant = Color(0xFFC2C7CF),
            ),
            dark = Palette(
                primary = Color(0xFF9BCBFB),
                onPrimary = Color(0xFF003354),
                primaryContainer = Color(0xFF0F4A73),
                onPrimaryContainer = Color(0xFFCEE5FF),
                secondaryContainer = Color(0xFF3B4858),
                onSecondaryContainer = Color(0xFFD5E4F7),
                surface = Color(0xFF101418),
                surfaceContainerLow = Color(0xFF0B0F13),
                surfaceContainer = Color(0xFF1C2024),
                surfaceContainerHigh = Color(0xFF262A2F),
                surfaceContainerHighest = Color(0xFF31353A),
                onSurface = Color(0xFFE0E2E8),
                onSurfaceVariant = Color(0xFFC2C7CF),
                outline = Color(0xFF8C9199),
                outlineVariant = Color(0xFF42474E),
            ),
        ),
        "sage" to Seed(
            color = Color(0xFF22D3EE),
            light = Palette(
                primary = Color(0xFF0891B2),
                onPrimary = Color(0xFFFFFFFF),
                primaryContainer = Color(0xFFCFFAFE),
                onPrimaryContainer = Color(0xFF083344),
                secondaryContainer = Color(0xFFE0F2FE),
                onSecondaryContainer = Color(0xFF0C4A6E),
                surface = Color(0xFFF8FAFC),
                surfaceContainerLow = Color(0xFFF1F5F9),
                surfaceContainer = Color(0xFFE2E8F0),
                surfaceContainerHigh = Color(0xFFCBD5E1),
                surfaceContainerHighest = Color(0xFF94A3B8),
                onSurface = Color(0xFF09090B),
                onSurfaceVariant = Color(0xFF475569),
                outline = Color(0xFF64748B),
                outlineVariant = Color(0xFFCBD5E1),
            ),
            dark = Palette(
                primary = Color(0xFF22D3EE),
                onPrimary = Color(0xFF09090B),
                primaryContainer = Color(0xFF164E63),
                onPrimaryContainer = Color(0xFFCFFAFE),
                secondaryContainer = Color(0xFF1E293B),
                onSecondaryContainer = Color(0xFFE2E8F0),
                surface = Color(0xFF09090B),
                surfaceContainerLow = Color(0xFF060608),
                surfaceContainer = Color(0xFF121216),
                surfaceContainerHigh = Color(0xFF1B1B22),
                surfaceContainerHighest = Color(0xFF272730),
                onSurface = Color(0xFFFAFAFA),
                onSurfaceVariant = Color(0xFFA1A1AA),
                outline = Color(0xFF71717A),
                outlineVariant = Color(0xFF27272A),
            ),
        ),
    )

    val graphitePaper = Palette(
        primary = Color(0xFF1A1918),
        onPrimary = Color(0xFFF5F2EB),
        primaryContainer = Color(0xFFE8E3D7),
        onPrimaryContainer = Color(0xFF1A1918),
        secondaryContainer = Color(0xFFE8E3D7),
        onSecondaryContainer = Color(0xFF1A1918),
        surface = Color(0xFFF5F2EB),
        surfaceContainerLow = Color(0xFFF1EDE4),
        surfaceContainer = Color(0xFFF5F2EB),
        surfaceContainerHigh = Color(0xFFEFEBE2),
        surfaceContainerHighest = Color(0xFFE8E3D7),
        onSurface = Color(0xFF1A1918),
        onSurfaceVariant = Color(0xFF5E5A54),
        outline = Color(0xFF4A4743),
        outlineVariant = Color(0xFFD5CFC2),
    )

    val graphiteSlate = Palette(
        primary = Color(0xFFE8EAED),
        onPrimary = Color(0xFF0D0D0E),
        primaryContainer = Color(0xFF1A1A1D),
        onPrimaryContainer = Color(0xFFE8EAED),
        secondaryContainer = Color(0xFF1A1A1D),
        onSecondaryContainer = Color(0xFFE8EAED),
        surface = Color(0xFF0D0D0E),
        surfaceContainerLow = Color(0xFF0B0B0C),
        surfaceContainer = Color(0xFF0D0D0E),
        surfaceContainerHigh = Color(0xFF141416),
        surfaceContainerHighest = Color(0xFF1A1A1D),
        onSurface = Color(0xFFE8EAED),
        onSurfaceVariant = Color(0xFF9A9CA1),
        outline = Color(0xFF7E8084),
        outlineVariant = Color(0xFF26272A),
    )

    val hiveWax = Palette(
        primary = Color(0xFF8A5100),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFFFDDB3),
        onPrimaryContainer = Color(0xFF2C1600),
        secondaryContainer = Color(0xFFF4E3CD),
        onSecondaryContainer = Color(0xFF2A1F14),
        surface = Color(0xFFFFF8F3),
        surfaceContainerLow = Color(0xFFFCF2E9),
        surfaceContainer = Color(0xFFF8ECE1),
        surfaceContainerHigh = Color(0xFFF3E5D7),
        surfaceContainerHighest = Color(0xFFEDDDCD),
        onSurface = Color(0xFF1F1B16),
        onSurfaceVariant = Color(0xFF5C4F43),
        outline = Color(0xFF85766A),
        outlineVariant = Color(0xFFDDCBBA),
    )

    val hiveComb = Palette(
        primary = Color(0xFFFFB95F),
        onPrimary = Color(0xFF2C1600),
        primaryContainer = Color(0xFF5A3A0E),
        onPrimaryContainer = Color(0xFFFFDDB3),
        secondaryContainer = Color(0xFF2F2A24),
        onSecondaryContainer = Color(0xFFF0E0CC),
        surface = Color(0xFF121214),
        surfaceContainerLow = Color(0xFF151517),
        surfaceContainer = Color(0xFF1A1A1D),
        surfaceContainerHigh = Color(0xFF212124),
        surfaceContainerHighest = Color(0xFF29292D),
        onSurface = Color(0xFFEDE6DD),
        onSurfaceVariant = Color(0xFFABA195),
        outline = Color(0xFF8D8379),
        outlineVariant = Color(0xFF34312D),
    )

    val hiveWaxWarning = Color(0xFF7A4A00)
    val hiveWaxError = Color(0xFF9E2B25)
    val hiveCombWarning = Color(0xFFF5D58A)
    val hiveCombError = Color(0xFFF0A39C)

    /** The honeycomb backdrop (themes.hive.comb). */
    const val COMB_CELL_DP = 24f
    const val COMB_LINE_ALPHA_DARK = 0.27f
    const val COMB_LINE_ALPHA_LIGHT = 0.11f
    const val COMB_GLOW_ALPHA_DARK = 0.7f
    const val COMB_GLOW_ALPHA_LIGHT = 0.75f
    const val COMB_BREATH_SECONDS = 6f
    const val COMB_PULSE_SECONDS = 4.5f
    const val COMB_FRAME_MS = 33L

    val warningLight = Color(0xFF7D5200)
    val warningDark = Color(0xFFF2C14E)
    val errorLight = Color(0xFFBA1A1A)
    val errorDark = Color(0xFFFFB4AB)
}
