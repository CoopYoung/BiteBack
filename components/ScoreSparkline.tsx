import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { COLORS, THEME } from '@/constants/colors';
import { bitterBand, isStandoutBitterBand } from '@/lib/bitterScale';
import { DISCOVER_SPARKLINE_WEEKS } from '@/lib/discover';

interface ScoreSparklineProps {
  points: (number | null)[];
  testID?: string;
}

const WIDTH = 64;
const HEIGHT = 24;
const GAP = 2;

export function ScoreSparkline({ points, testID = 'score-sparkline' }: ScoreSparklineProps) {
  const values = points.slice(-DISCOVER_SPARKLINE_WEEKS);
  while (values.length < DISCOVER_SPARKLINE_WEEKS) values.unshift(null);
  const barWidth = (WIDTH - GAP * (DISCOVER_SPARKLINE_WEEKS - 1)) / DISCOVER_SPARKLINE_WEEKS;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Eight week Bitter Scale trend"
      style={styles.wrap}
    >
      <Svg width={WIDTH} height={HEIGHT}>
        {values.map((value, index) => {
          const score = value == null ? 0 : Math.max(0, Math.min(100, value));
          const barHeight = value == null ? 2 : Math.max(3, (score / 100) * HEIGHT);
          const x = index * (barWidth + GAP);
          const y = HEIGHT - barHeight;
          return (
            <Rect
              key={`spark-${index}`}
              x={x}
              y={y}
              width={barWidth}
              height={barHeight}
              rx={1}
              fill={
                value == null
                  ? COLORS.gray700
                  : isStandoutBitterBand(bitterBand(score))
                    ? score >= 80
                      ? COLORS.bitterSweet
                      : COLORS.bitterAvoid
                    : COLORS.gray400
              }
            />
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: WIDTH,
    height: HEIGHT,
    justifyContent: 'flex-end',
    marginLeft: THEME.spacing.sm,
  },
});
