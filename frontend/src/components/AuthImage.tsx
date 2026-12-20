import React, { useEffect, useState } from 'react';
import { Image, Platform, type ImageStyle, type StyleProp } from 'react-native';
import { BASE } from '../models/api';
import { getAccessToken } from '../models/api';

/** Shows a private file image. Phones send the sign-in token as a header; the web loads it as a blob first. */
export function AuthImage({ fileId, path, style, label }: { fileId?: string; path?: string; style: StyleProp<ImageStyle>; label?: string }) {
  const url = path ? `${BASE}${path}` : `${BASE}/files/${fileId}`;
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let revoke: string | null = null;
    fetch(url, { headers: { Authorization: `Bearer ${getAccessToken()}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b) {
          revoke = URL.createObjectURL(b);
          setSrc(revoke);
        }
      })
      .catch(() => null);
    return () => {
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [url]);
  const source = Platform.OS === 'web' ? (src ? { uri: src } : null) : { uri: url, headers: { Authorization: `Bearer ${getAccessToken()}` } };
  if (!source) return null;
  return <Image source={source} style={style} resizeMode="contain" accessibilityLabel={label} />;
}
