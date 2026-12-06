import React from "react";
import { Dialog } from "@/components/ui";

/**
 * Shared "Cancel registration?" confirmation shown when the user tries to
 * leave a signup/verification flow with entered data. Consumers pass
 * localized strings; defaults match the Vonix copy.
 */
export function CancelRegistrationDialog({
  visible,
  onKeepEditing,
  onConfirm,
  title = "Cancel registration?",
  message = "Your entered details will be lost if you go back now.",
  keepLabel = "Keep editing",
  confirmLabel = "Yes, cancel",
}: {
  visible: boolean;
  onKeepEditing: () => void;
  onConfirm: () => void;
  title?: string;
  message?: string;
  keepLabel?: string;
  confirmLabel?: string;
}) {
  return (
    <Dialog
      visible={visible}
      title={title}
      description={message}
      onClose={onKeepEditing}
      secondaryAction={{ label: keepLabel, onPress: onKeepEditing }}
      primaryAction={{ label: confirmLabel, tone: "danger", onPress: onConfirm }}
    />
  );
}
