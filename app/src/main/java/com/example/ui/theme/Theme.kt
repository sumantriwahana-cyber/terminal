package com.example.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp

private val QuantumDarkColorScheme = darkColorScheme(
    primary = QuantumCyan,
    onPrimary = QuantumObsidian,
    primaryContainer = QuantumSurfaceHighlight,
    onPrimaryContainer = QuantumCyan,
    secondary = QuantumIndigo,
    onSecondary = QuantumTextPrimary,
    secondaryContainer = QuantumSurfaceElevated,
    onSecondaryContainer = QuantumTextPrimary,
    tertiary = QuantumBullish,
    onTertiary = QuantumObsidian,
    error = QuantumBearish,
    onError = QuantumTextPrimary,
    errorContainer = QuantumBearishBg,
    onErrorContainer = QuantumBearish,
    background = QuantumObsidian,
    onBackground = QuantumTextPrimary,
    surface = QuantumSurface,
    onSurface = QuantumTextPrimary,
    surfaceVariant = QuantumSurfaceElevated,
    onSurfaceVariant = QuantumTextSecondary,
    outline = QuantumGlassBorder,
    outlineVariant = QuantumTextMuted
)

val QuantumShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp)
)

@Composable
fun QuantumTheme(
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = QuantumDarkColorScheme,
        typography = QuantumTypography,
        shapes = QuantumShapes,
        content = content
    )
}
