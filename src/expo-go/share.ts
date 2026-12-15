import * as Sharing from "expo-sharing"

// Stand-in for react-native-share in Expo Go: always opens the phone's share menu, also for WhatsApp.
const open = ({ url, type, title }: { url: string; type?: string; title?: string }) => Sharing.shareAsync(url, { mimeType: type, dialogTitle: title })

export const Social = { Whatsapp: "whatsapp" }

export default { open, shareSingle: open }
