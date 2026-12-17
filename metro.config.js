const { getDefaultConfig } = require("expo/metro-config")

// Expo Go is handled at runtime (src/native): no switch is needed here, however Metro is started.
module.exports = getDefaultConfig(__dirname)
