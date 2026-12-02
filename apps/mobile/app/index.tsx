import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../store/auth';
import { colors } from '../components/ui';

export default function Index() {
  const { status, verified } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.wrap}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>CP</Text>
        </View>
        <Text style={styles.title}>Campus Pool</Text>
        <Text style={styles.subtitle}>Verified rides, shared by students.</Text>
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary} />
      </View>
    );
  }

  if (status === 'signed_out') return <Redirect href="/auth/login" />;
  if (!verified) return <Redirect href="/verification" />;
  return <Redirect href="/tabs/home" />;
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  logo: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#fff', fontSize: 26, fontWeight: '800' },
  title: { marginTop: 18, fontSize: 24, fontWeight: '800', color: colors.text },
  subtitle: { marginTop: 6, fontSize: 13, color: colors.muted },
});
