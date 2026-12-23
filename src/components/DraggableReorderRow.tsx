import React, { useMemo } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { GripVertical } from 'lucide-react-native';
import { colors, radius, spacing } from '../theme';

const ESTIMATED_ROW_HEIGHT = 72;

interface DraggableReorderRowProps {
  index: number;
  totalCount: number;
  isDragging: boolean;
  dragOffsetY: number;
  onDragStart: (index: number) => void;
  onDragMove: (offsetY: number) => void;
  onDragEnd: (fromIndex: number, toIndex: number) => void;
  children: React.ReactNode;
}

export function DraggableReorderRow({
  index,
  totalCount,
  isDragging,
  dragOffsetY,
  onDragStart,
  onDragMove,
  onDragEnd,
  children,
}: DraggableReorderRowProps): React.JSX.Element {
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => totalCount > 1,
        onMoveShouldSetPanResponder: () => totalCount > 1,
        onPanResponderGrant: () => {
          onDragStart(index);
        },
        onPanResponderMove: (_, gesture) => {
          onDragMove(gesture.dy);
        },
        onPanResponderRelease: (_, gesture) => {
          const deltaRows = Math.round(gesture.dy / ESTIMATED_ROW_HEIGHT);
          const targetIndex = Math.max(
            0,
            Math.min(totalCount - 1, index + deltaRows),
          );
          onDragEnd(index, targetIndex);
        },
        onPanResponderTerminate: () => {
          onDragEnd(index, index);
        },
      }),
    [index, totalCount, onDragStart, onDragMove, onDragEnd],
  );

  return (
    <View
      style={[
        styles.row,
        isDragging && [
          styles.rowDragging,
          { transform: [{ translateY: dragOffsetY }] },
        ],
      ]}>
      <View style={styles.content}>{children}</View>
      {totalCount > 1 ? (
        <View {...responder.panHandlers} style={styles.handle}>
          <GripVertical
            size={18}
            color={isDragging ? colors.PRIMARY_GOLD : colors.TEXT_MUTED}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 1,
  },
  rowDragging: {
    zIndex: 20,
    elevation: 6,
    backgroundColor: colors.SURFACE_ELEVATED,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.PRIMARY_GOLD,
  },
  content: {
    flex: 1,
  },
  handle: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

