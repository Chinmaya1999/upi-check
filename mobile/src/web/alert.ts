// Browser-preview only. react-native-web's Alert.alert does nothing, so confirmations (Sign out, Delete…) silently never appear.
// This maps them to the browser's own dialogs: one button → alert, two or more → confirm (OK runs the first non-cancel button).
import { Alert, Platform, type AlertButton } from 'react-native';

if (Platform.OS === 'web') {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    if (!buttons || buttons.length <= 1) { window.alert(text); buttons?.[0]?.onPress?.(); return; }
    const cancel = buttons.find((b) => b.style === 'cancel');
    const action = buttons.find((b) => b !== cancel) ?? buttons[0]!;
    if (window.confirm(`${text}\n\nOK = ${action.text ?? 'Continue'}   ·   Cancel = ${cancel?.text ?? 'Cancel'}`)) action.onPress?.(); else cancel?.onPress?.();
  };
}
