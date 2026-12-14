import { Redirect } from 'expo-router'

/** Mosques discovery lives on Home; keep this route so old /mosques links still open. */
export default function MosquesScreen() {
  return <Redirect href="/(tabs)" />
}
