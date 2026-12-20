import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme/theme';
import { Icon, type IconName } from './index';

/** Six dots and a big number pad. Calls onComplete when six digits are entered. */
export function PinPad({
  value,
  onChange,
  onComplete,
  extraKey,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete: (v: string) => void;
  extraKey?: { icon: IconName; label: string; onPress: () => void };
  disabled?: boolean;
}) {
  const t = useTheme();
  const press = (d: string) => {
    if (disabled || value.length >= 6) return;
    const next = value + d;
    onChange(next);
    if (next.length === 6) onComplete(next);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'x', '0', '<'];
  return (
    <View style={{ alignItems: 'center', gap: 28 }}>
      <View accessible={true} style={{ flexDirection: 'row', gap: 16 }} accessibilityLabel={`${value.length} of 6 digits entered`}>
        {Array.from({ length: 6 }).map((_, i) => (
          <View
            key={i}
            style={{
              width: 16,
              height: 16,
              borderRadius: 8,
              borderWidth: 2,
              borderColor: t.c.link,
              backgroundColor: i < value.length ? t.c.link : 'transparent',
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 300, justifyContent: 'space-between', rowGap: 14 }}>
        {keys.map((k) => {
          if (k === 'x') {
            return extraKey ? (
              <Pressable
                key={k}
                onPress={extraKey.onPress}
                accessibilityLabel={extraKey.label}
                style={{ width: 84, height: 72, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={extraKey.icon} size={30} color={t.c.link} />
              </Pressable>
            ) : (
              <View key={k} style={{ width: 84, height: 72 }} />
            );
          }
          if (k === '<') {
            return (
              <Pressable
                key={k}
                onPress={() => onChange(value.slice(0, -1))}
                accessibilityLabel="Delete"
                style={{ width: 84, height: 72, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="backspace-outline" size={28} color={t.c.text} />
              </Pressable>
            );
          }
          return (
            <Pressable
              key={k}
              onPress={() => press(k)}
              accessibilityLabel={k}
              style={({ pressed }) => ({
                width: 84,
                height: 72,
                borderRadius: 36,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed ? t.c.primarySoft : t.c.surface,
                borderWidth: 1,
                borderColor: t.c.border,
              })}
            >
              <Text style={{ fontSize: 28, fontWeight: '500', color: t.c.text }}>{k}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
