import { Platform, StyleSheet, View } from 'react-native';
import { colors } from '../../theme/colors';

const IFRAME_SRC = '/artifacts/tradeflow-dashboard-plug-play.html';

/** Full-viewport plug-and-play production dashboard artifact (design reference). */
export function DashboardPlugPlayFrame() {
  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    <View style={styles.frame}>
      <iframe
        title="TradeFlow OS — Production dashboard plug & play"
        src={IFRAME_SRC}
        style={{
          border: 'none',
          width: '100%',
          height: '100%',
          background: colors.navy,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 0 },
});