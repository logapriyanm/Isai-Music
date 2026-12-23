import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radius } from '../theme';

interface ArtworkTileProps {
  initials: string;
  backgroundColor: string;
  artworkUri?: string;
  size?: number;
  borderRadius?: number;
  style?: ViewStyle;
}

export function ArtworkTile({
  initials: _initials,
  backgroundColor,
  artworkUri,
  size = 52,
  borderRadius = radius.md,
  style,
}: ArtworkTileProps): React.JSX.Element {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [artworkUri]);

  const showImage = Boolean(artworkUri && artworkUri.trim() && !imageError);

  return (
    <View
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius,
          backgroundColor,
        },
        style,
      ]}>
      {showImage ? (
        <Image
          source={{ uri: artworkUri }}
          onError={() => setImageError(true)}
          style={[styles.image, { borderRadius }]}
          resizeMode="cover"
        />
      ) : (
        <Image
          source={require('../../assets/isai_logo.png')}
          style={[styles.image, { borderRadius }]}
          resizeMode="cover"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
