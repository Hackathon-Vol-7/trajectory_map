import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LAUNCH_SPLASH } from "../config/launchSplash";

/**
 * 起動直後にアプリ名を全画面で表示し、表示時間が過ぎたら onFinish を呼ぶ。
 * @param {{ onFinish: () => void, durationMs?: number }} props
 */
export default function LaunchSplash({ onFinish, durationMs = LAUNCH_SPLASH.durationMs }) {
  useEffect(() => {
    const timer = setTimeout(onFinish, durationMs);
    return () => clearTimeout(timer);
    // 仕様: タイマーはマウント時に1回だけ登録する
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar style={LAUNCH_SPLASH.statusBarStyle} />
      <Text
        accessibilityRole="header"
        accessibilityLabel={LAUNCH_SPLASH.title}
        style={styles.title}
      >
        {LAUNCH_SPLASH.title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    backgroundColor: LAUNCH_SPLASH.backgroundColor,
    flex: 1,
    justifyContent: "center",
  },
  title: {
    color: LAUNCH_SPLASH.textColor,
    fontSize: LAUNCH_SPLASH.fontSize,
    fontWeight: LAUNCH_SPLASH.fontWeight,
  },
});
