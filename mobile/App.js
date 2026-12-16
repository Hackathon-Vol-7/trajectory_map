import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, View } from "react-native";
import LaunchSplash from "./src/components/LaunchSplash";

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8080";

export default function App() {
  const [message, setMessage] = useState("API に接続しています…");
  const [loading, setLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    fetch(`${apiUrl}/api/hello`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data) => setMessage(data.message))
      .catch(() => setMessage("API に接続できません。README の接続先設定を確認してください。"))
      .finally(() => setLoading(false));
  }, []);

  if (showSplash) {
    return <LaunchSplash onFinish={() => setShowSplash(false)} />;
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.card}>
        <Text style={styles.title}>Track Mapping</Text>
        {loading ? <ActivityIndicator /> : <Text style={styles.message}>{message}</Text>}
        <Text style={styles.caption}>API: {apiUrl}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    backgroundColor: "#eef3f8",
    flex: 1,
    justifyContent: "center",
  },
  card: {
    backgroundColor: "white",
    borderRadius: 16,
    gap: 16,
    margin: 24,
    padding: 28,
    width: "85%",
  },
  title: {
    color: "#16324f",
    fontSize: 28,
    fontWeight: "700",
  },
  message: {
    color: "#24445f",
    fontSize: 18,
  },
  caption: {
    color: "#718096",
    fontSize: 12,
  },
});
