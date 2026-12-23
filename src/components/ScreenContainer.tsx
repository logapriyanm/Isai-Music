import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';

interface ScreenContainerProps {
  children: React.ReactNode;
  style?: ViewStyle;
  includeBottomInset?: boolean;
}

export function ScreenContainer({
  children,
  style,
  includeBottomInset = false,
}: ScreenContainerProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const insetStyle: ViewStyle = {
    paddingTop: insets.top,
    paddingBottom: includeBottomInset ? insets.bottom : 0,
  };

  return <View style={[styles.root, insetStyle, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
