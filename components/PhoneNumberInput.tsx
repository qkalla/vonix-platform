import React from "react";
import { TextInput, type TextInputProps } from "react-native";
import { normalizePhoneInput } from "@/services/phoneNumber";

type PhoneNumberInputProps = Omit<
  TextInputProps,
  "keyboardType" | "onChangeText" | "value"
> & {
  value: string;
  onChangeText: (value: string) => void;
};

export function PhoneNumberInput({
  onChangeText,
  value,
  ...props
}: PhoneNumberInputProps) {
  return (
    <TextInput
      {...props}
      autoComplete={props.autoComplete ?? "tel"}
      keyboardType="phone-pad"
      maxLength={props.maxLength ?? 16}
      onChangeText={(nextValue) => onChangeText(normalizePhoneInput(nextValue))}
      placeholder={props.placeholder ?? "+374 XXXXXXXXX"}
      value={value}
    />
  );
}
