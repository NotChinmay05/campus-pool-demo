import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

/** Honest notice about console-only OTP delivery (APP.md 6.1). */
export function DevelopmentNotice({ code }: { code?: string }) {
  return (
    <View style={styles.box}>
      <Text style={styles.title}>Development mode</Text>
      <Text style={styles.body}>
        {code
          ? `DEV_OTP_ECHO is on. Your code is ${code}.`
          : 'The code is printed in the Campus Pool server console, not sent by SMS or a real mail provider.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.goldSoft,
    borderWidth: 1,
    borderColor: '#f6d58a',
    padding: theme.spacing.md,
    gap: 3,
  },
  title: {
    color: '#92400e',
    fontSize: theme.type.tiny,
    fontWeight: theme.type.weightBlack,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  body: {
    color: '#92400e',
    fontSize: theme.type.small,
    lineHeight: 18,
  },
});
