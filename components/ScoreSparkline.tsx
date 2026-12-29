import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import Animated, {
  ReduceMotion,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { COLORS, THEME } from '@/constants/colors';
import { bitterBandColor } from '@/lib/bitterScale';
import { DISCOVER_SPARKLINE_WEEKS } from '@/lib/discover';
import { EASE_OUT, consumeFirstAppearance, staggerDelay, useReduceMotion } from '@/lib/motion';

const AnimatedRect = Animated.createAnimatedComponent(Rect);

interface ScoreSparklineProps {
  points: (number | null)[];
  testID?: string;
}

const WIDTH = 64;
const HEIGHT = 24;
const GAP = 2;

function SparkBar({
  index,
  value,
  barWidth,
  play,
  reduceMotion,
}: {
  index: number;
  value: number | null;
  barWidth: number;
  play: boolean;
  reduceMotion: boolean;
}) {
  const score = value == null ? 0 : Math.max(0, Math.min(100, value));
  const barHeight = value == null ? 2 : Math.max(3, (score / 100) * HEIGHT);
  const grow = useSharedValue(play && !reduceMotion ? 0 : 1);

  useEffect(() => {
    if (!play || reduceMotion) {
      grow.set(1);
      return;
    }
    grow.set(0);
    grow.set(
      withDelay(
        staggerDelay(index),
        withTiming(1, { duration: 280, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
      ),
    );
  }, [grow, index, play, reduceMotion]);

  const animatedProps = useAnimatedProps(() => {
    const height = Math.max(1, barHeight * grow.get());
    return {
      height,
      y: HEIGHT - height,
    };
  });

  return (
    <AnimatedRect
      x={index * (barWidth + GAP)}
      width={barWidth}
      rx={1}
      fill={value == null ? COLORS.gray700 : bitterBandColor(score)}
      animatedProps={animatedProps}
    />
  );
}

export function ScoreSparkline({ points, testID = 'score-sparkline' }: ScoreSparklineProps) {
  const reduceMotion = useReduceMotion();
  const play = consumeFirstAppearance(`spark:${testID}`);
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
        {values.map((value, index) => (
          <SparkBar
            key={`spark-${index}`}
            index={index}
            value={value}
            barWidth={barWidth}
            play={play}
            reduceMotion={reduceMotion}
          />
        ))}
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
