import { Pressable, TextInput, View } from 'react-native';

import { FONT_FAMILY, makeStyles, radius, space, touch, type, useTheme } from '@/theme';

import { Icon } from './icons';

/**
 * The iOS search field: a grey rounded field with a magnifier, and a clear button once there's
 * text. Sits under the large title (Devices).
 */
export function SearchField({
  value,
  onChangeText,
  placeholder = 'Search',
  label,
  onSubmitEditing,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  /** What's being searched, for screen readers ("Search devices"). */
  label?: string;
  onSubmitEditing?: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Icon name="search" size={17} color={colors.text2} weight={2} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.text2}
        selectionColor={colors.tint}
        cursorColor={colors.tint}
        accessibilityLabel={label ?? placeholder}
        accessibilityRole="search"
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="never"
        onSubmitEditing={onSubmitEditing}
        style={styles.input}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={12}
          style={styles.clear}>
          <Icon name="xmark" size={10} color={colors.secondaryGroupedBackground} weight={3.5} />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  field: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2 - 2,
    paddingHorizontal: space.s2,
    borderRadius: radius.field,
    borderCurve: 'continuous',
    backgroundColor: colors.raised,
  },
  input: {
    flex: 1,
    minHeight: touch.min - 8,
    color: colors.label,
    fontFamily: FONT_FAMILY,
    fontSize: type.body.fontSize,
    fontWeight: type.body.fontWeight,
    paddingVertical: 0,
  },
  clear: {
    width: 17,
    height: 17,
    borderRadius: radius.pill,
    backgroundColor: colors.text2,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
