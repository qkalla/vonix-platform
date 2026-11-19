// You can explore the built-in icon families and icons on the web at https://icons.expo.fyi/

import Ionicons from '@expo/vector-icons/Ionicons';
import { type IconProps } from '@expo/vector-icons/build/createIconSet';
import { type ComponentProps } from 'react';

export function TabBarIcon({ style, ...rest }: IconProps<ComponentProps<typeof Ionicons>['name']>) {
  const active =
    typeof rest.color === "string" &&
    rest.color.toLowerCase() === "#2563eb";
  return (
    <Ionicons
      size={25}
      style={[
        {
          marginBottom: -3,
          ...(active
            ? {
                textShadowColor: "#2563EB",
                textShadowOffset: { width: 0, height: 0 },
                textShadowRadius: 9,
              }
            : {}),
        },
        style,
      ]}
      {...rest}
    />
  );
}
