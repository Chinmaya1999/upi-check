// Browser-preview only: Reanimated's dev "strict" logger flags shared-value reads inside animated styles on web. They are false alarms here.
import { Platform } from 'react-native';
import { configureReanimatedLogger, ReanimatedLogLevel } from 'react-native-reanimated';

if (Platform.OS === 'web') configureReanimatedLogger({ level: ReanimatedLogLevel.warn, strict: false });
