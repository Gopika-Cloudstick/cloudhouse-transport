const path = require("path")
const { getDefaultConfig } = require("expo/metro-config")

const config = getDefaultConfig(__dirname)

// "expo start --go" previews the app in Expo Go, which does not contain these native packages
if (process.argv.includes("--go")) {
	const standIns = { "react-native-mmkv": "mmkv.ts", "react-native-share": "share.ts" }
	config.resolver.resolveRequest = (context, name, platform) =>
		standIns[name] ? { type: "sourceFile", filePath: path.join(__dirname, "src/expo-go", standIns[name]) } : context.resolveRequest(context, name, platform)
}

module.exports = config
