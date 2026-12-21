import { Redirect } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  AppScreen,
  AppText,
  Badge,
  BottomSheet,
  Card,
  Chip,
  Divider,
  InfoRow,
  OfflineNotice,
  PlateBadge,
  PriceRow,
  PrimaryButton,
  ProgressBar,
  ScreenState,
  SearchBar,
  Section,
  SecondaryButton,
  SegmentedControl,
  Skeleton,
  StatusPill,
  TextField,
  Timeline,
  TopBar,
} from "@/components/ui";
import { BookingFooter } from "@/components/booking/BookingFooter";
import { BookingSheet } from "@/components/booking/BookingSheet";
import { RouteBlock } from "@/components/booking/RouteBlock";
import { useTokens } from "@/components/ui/useTokens";
import type { DesignTokens } from "@/constants/tokens";

function GalleryLabel({ children }: { children: string }) {
  const tokens = useTokens();
  return (
    <AppText
      variant="captionSmall"
      weight="semibold"
      tone="muted"
      style={{ letterSpacing: 0.8, textTransform: "uppercase" }}
    >
      {children}
    </AppText>
  );
}

function Demo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <GalleryLabel>{label}</GalleryLabel>
      {children}
    </View>
  );
}

export default function DevGalleryScreen() {
  const tokens = useTokens();
  const styles = createGalleryStyles(tokens);
  const [segment, setSegment] = useState("One");
  const [query, setQuery] = useState("");
  const [sheetVisible, setSheetVisible] = useState(false);
  const [field, setField] = useState("");

  if (!__DEV__) return <Redirect href="/(tabs)" />;

  return (
    <AppScreen scroll contentStyle={styles.content}>
      <TopBar title="UI Kit Gallery" showBack={false} bordered={false} />
      <OfflineNotice />

      <Demo label="Typography">
        <AppText variant="screenTitle">Screen title</AppText>
        <AppText variant="sectionTitle">Section title</AppText>
        <AppText variant="cardTitle">Card title</AppText>
        <AppText variant="body">Body text — the quick brown fox jumps over the lazy dog.</AppText>
        <AppText variant="bodyCompact" tone="muted">Body compact, muted tone.</AppText>
        <AppText variant="label" weight="semibold">Label semibold</AppText>
        <AppText variant="caption" tone="muted">Caption muted</AppText>
        <AppText variant="captionSmall" tone="subtle">Caption small subtle</AppText>
      </Demo>

      <Demo label="Buttons">
        <PrimaryButton label="Primary pill button" onPress={() => undefined} fullWidth />
        <SecondaryButton label="Secondary pill button" onPress={() => undefined} fullWidth />
        <View style={styles.buttonRow}>
          <SecondaryButton label="Cancel" onPress={() => undefined} style={{ flex: 1 }} />
          <PrimaryButton label="Confirm" onPress={() => undefined} style={{ flex: 1 }} />
        </View>
      </Demo>

      <Demo label="Badges & status">
        <View style={styles.chipWrap}>
          <StatusPill label="Confirmed" tone="success" />
          <StatusPill label="Pending" tone="warning" />
          <StatusPill label="Cancelled" tone="danger" />
          <StatusPill label="Neutral" tone="neutral" />
          <Badge label="New" tone="primary" />
          <PlateBadge plateNumber="11-A-12345" />
        </View>
      </Demo>

      <Demo label="Inputs">
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Search…"
          accessibilityLabel="Search"
        />
        <TextField placeholder="Text field" value={field} onChangeText={setField} />
        <View style={styles.chipWrap}>
          <Chip label="Chip selected" selected onPress={() => undefined} />
          <Chip label="Chip idle" selected={false} onPress={() => undefined} />
        </View>
        <SegmentedControl
          value={segment}
          onChange={setSegment}
          options={["One", "Two", "Three"]}
        />
      </Demo>

      <Demo label="Section + info rows (flat, no card)">
        <Section title="Order details" subtitle="Flat section header">
          <InfoRow label="Pickup" value="Selected pickup point" icon="location-outline" showDivider />
          <InfoRow label="Drop-off" value="Kentron, 12" icon="flag-outline" showDivider />
          <InfoRow label="Payment" value="Cash on delivery" icon="cash-outline" />
        </Section>
      </Demo>

      <Demo label="Card + price rows">
        <Card>
          <PriceRow label="Items" amount={12400} />
          <PriceRow label="Delivery fee" amount={500} />
          <PriceRow label="Discount" amount={-1000} emphasis="discount" />
          <Divider style={{ marginVertical: 8 }} />
          <PriceRow label="Total" amount={11900} emphasis="total" />
        </Card>
        <ProgressBar progress={0.66} accessibilityLabel="Order progress" />
      </Demo>

      <Demo label="Timeline">
        <Card>
          <Timeline
            items={[
              { title: "Order placed", time: "12:01", complete: true },
              { title: "Preparing", time: "12:04", complete: true },
              { title: "Courier on the way", time: "12:11", current: true },
              { title: "Delivered", time: "—" },
            ]}
          />
        </Card>
      </Demo>

      <Demo label="ScreenState — loading">
        <Card>
          <ScreenState loading loadingRows={2} error={null} empty={null}>
            <AppText>Hidden while loading</AppText>
          </ScreenState>
        </Card>
      </Demo>

      <Demo label="ScreenState — empty">
        <Card>
          <ScreenState
            loading={false}
            error={null}
            empty={{
              title: "No orders yet",
              description: "Your completed orders will appear here.",
              icon: "receipt-outline",
            }}
          >
            <AppText>Hidden in empty state</AppText>
          </ScreenState>
        </Card>
      </Demo>

      <Demo label="ScreenState — error">
        <Card>
          <ScreenState
            loading={false}
            empty={null}
            error={{
              title: "Something went wrong",
              description: "Check your connection and try again.",
              retryLabel: "Retry",
              onRetry: () => undefined,
            }}
          >
            <AppText>Hidden in error state</AppText>
          </ScreenState>
        </Card>
      </Demo>

      <Demo label="ScreenState — ready">
        <Card>
          <ScreenState loading={false} error={null} empty={null}>
            <AppText variant="bodyCompact">Ready content renders here.</AppText>
          </ScreenState>
        </Card>
      </Demo>

      <Demo label="Skeleton">
        <View style={{ gap: 8 }}>
          <Skeleton width="100%" height={16} />
          <Skeleton width="70%" height={16} />
          <Skeleton width="40%" height={40} radius={tokens.radii.card} />
        </View>
      </Demo>

      <Demo label="Bottom sheet">
        <SecondaryButton
          label="Open bottom sheet"
          onPress={() => setSheetVisible(true)}
          fullWidth
        />
        <BottomSheet
          visible={sheetVisible}
          title="Sheet title"
          onClose={() => setSheetVisible(false)}
        >
          <AppText variant="body">Sheet body content.</AppText>
          <PrimaryButton
            label="Done"
            onPress={() => setSheetVisible(false)}
            fullWidth
          />
        </BottomSheet>
      </Demo>

      <Demo label="Booking sheet (gorhm + footer + route block, not wired)">
        <SecondaryButton
          label="Open booking sheet"
          onPress={() => setSheetVisible(true)}
          fullWidth
        />
        {sheetVisible && (
          <BookingSheet
            visible={sheetVisible}
            snapPoints={["%30", "%60", "%90"]}
            index={1}
            onIndexChange={() => undefined}
            onClose={() => setSheetVisible(false)}
            content={
              <>
                <RouteBlock
                  origin={{ description: "Republic Square, Yerevan" }}
                  destination={{ description: "Cascade, Yerevan" }}
                  onPickupPress={() => undefined}
                  onDestinationPress={() => undefined}
                  onSwapPress={() => undefined}
                />
                <Skeleton width="100%" height={72} radius={tokens.radii.card} />
                <Skeleton width="60%" height={72} radius={tokens.radii.card} />
                <Skeleton width="80%" height={72} radius={tokens.radii.card} />
              </>
            }
            footer={
              <BookingFooter
                routeSummary="2.9 km · 5 min route"
                paymentMethod="Cash"
                paymentLabel="Choose payment"
                promoLabel="Add promo"
                prefsLabel="Preferences"
                onPaymentPress={() => undefined}
                onPromoPress={() => undefined}
                onPrefsPress={() => undefined}
                onConfirmPress={() => undefined}
                confirmLabel="Confirm Start · 600 ֏"
                fareAmd={600}
              />
            }
          />
        )}
      </Demo>
    </AppScreen>
  );
}

const createGalleryStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    content: {
      gap: tokens.spacing.xl,
    },
    buttonRow: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
    },
    chipWrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: tokens.spacing.xs,
      alignItems: "center",
    },
  });
