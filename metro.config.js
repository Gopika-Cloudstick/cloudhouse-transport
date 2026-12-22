const { getDefaultConfig } = require("expo/metro-config")

// Expo Go is handled at runtime (src/native): no switch is needed here, however Metro is started.
const config = getDefaultConfig(__dirname)

// superadmin-web/ is the separate platform console (Vite + React DOM), not part of the mobile app bundle.
config.resolver.blockList = [].concat(config.resolver.blockList || [], [/[\\/]superadmin-web[\\/].*/])

module.exports = config
