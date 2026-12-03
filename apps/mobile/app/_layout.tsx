import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthStore } from '../src/auth/store';
import { theme } from '../src/theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 5000,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Route guard (APP.md 13.2): unauthenticated -> auth, signed in without a
 * verified phone -> phone, otherwise the tabs. The server is still the source
 * of truth; this only chooses the first screen.
 */
function AuthGate() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const hydrate = useAuthStore((state) => state.hydrate);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (status === 'loading') return;
    const inAuthGroup = segments[0] === '(auth)';

    if (status === 'signedOut') {
      if (!inAuthGroup) router.replace('/(auth)/email');
      return;
    }

    if (!user?.phoneVerified) {
      const onPhoneStep =
        inAuthGroup && (segments[1] === 'phone' || segments[1] === 'phone-otp');
      if (!onPhoneStep) router.replace('/(auth)/phone');
      return;
    }

    if (inAuthGroup) router.replace('/(tabs)/home');
  }, [status, user?.phoneVerified, segments, router]);

  if (status !== 'loading') return null;

  return (
    <View style={styles.splash}>
      <ActivityIndicator size="large" color={theme.colors.brandStrong} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bg } }} />
        <AuthGate />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
