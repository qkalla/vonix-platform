import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  quoteFailed,
  quoteSucceeded,
  quoteStarted,
  selectDestination,
  selectOrigin,
  selectQuote,
  selectQuoteStatus,
  selectService,
} from "@/store/vonixSlices";
import { requestRouteQuote } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { useTokens } from "@/components/ui/useTokens";
import { AppText } from "@/components/ui/primitives";
import { BookingSheet } from "./BookingSheet";
import { BookingFooter } from "./BookingFooter";
import { RouteBlock } from "./RouteBlock";
import { VehicleList } from "./VehicleList";
import type { ServiceConfig } from "./serviceConfigs";
import { RIDE_CONFIG } from "./serviceConfigs";

type BookingScreenProps = {
  serviceConfig: ServiceConfig;
  mapContent?: React.ReactNode;
  onConfirm?: (fareAmd: number, optionId: string) => void;
};

const QUOTE_TIMEOUT_MS = 6000;

export function BookingScreen({
  serviceConfig,
  mapContent,
  onConfirm,
}: BookingScreenProps) {
  const dispatch = useDispatch<AppDispatch>();
  const { t } = useLanguage();
  const tokens = useTokens();

  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);
  const quote = useSelector(selectQuote);
  const quoteStatus = useSelector(selectQuoteStatus);

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteRef = useRef<AbortController | null>(null);

  const hasRoute = Boolean(origin && destination);
  const isIdle = !hasRoute;
  const isQuoting = quoteStatus === "loading";
  const isQuoted = quoteStatus === "ready" && Boolean(quote);
  const isError = quoteStatus === "failed" || Boolean(quoteError);

  const clearPending = useCallback(() => {
    quoteRef.current?.abort();
    quoteRef.current = null;
  }, []);

  useEffect(() => {
    return () => clearPending();
  }, [clearPending]);

  const requestQuote = useCallback(() => {
    if (!origin || !destination || serviceConfig.service !== service) return;
    if (quoteStatus === "ready" && quote) return;

    clearPending();
    quoteRef.current = new AbortController();
    const signal = quoteRef.current.signal;
    dispatch(quoteStarted());
    setQuoteError(null);

    const timeoutId = setTimeout(() => {
      if (!signal.aborted) {
        setQuoteError(t("booking.noVehicles"));
        dispatch(quoteFailed(t("booking.noVehicles")));
      }
    }, QUOTE_TIMEOUT_MS);

    void requestRouteQuote(
      serviceConfig.service,
      origin,
      destination,
      signal,
      undefined,
      "start",
      [],
    )
      .then((result) => {
        if (signal.aborted) return;
        clearTimeout(timeoutId);
        dispatch(quoteSucceeded(result));
        setSelectedOptionId(null);
      })
      .catch((cause: unknown) => {
        if (signal.aborted) return;
        clearTimeout(timeoutId);
        const message =
          cause instanceof Error ? cause.message : t("booking.noVehicles");
        setQuoteError(message);
        dispatch(quoteFailed(message));
      });
  }, [
    origin,
    destination,
    serviceConfig.service,
    service,
    quoteStatus,
    quote,
    dispatch,
    clearPending,
    t,
  ]);

  useEffect(() => {
    if (hasRoute && !isQuoting && !isQuoted && !isError) {
      requestQuote();
    }
  }, [hasRoute, isQuoting, isQuoted, isError, requestQuote]);

  const handleSelectOption = useCallback((optionId: string) => {
    setSelectedOptionId(optionId);
  }, []);

  const handleConfirm = useCallback(() => {
    if (!quote || !selectedOptionId) return;
    void onConfirm?.(quote.fareAmd, selectedOptionId);
  }, [quote, selectedOptionId, onConfirm]);

  const routeSummary = origin && destination
    ? `${Math.round((quote?.distanceMeters ?? 0) / 1000)} km · ${Math.round((quote?.durationSeconds ?? 0) / 60)} min route`
    : "";

  const paymentMethod = t("payment.cash");
  const confirmLabel = isQuoted && quote
    ? `${t("booking.confirm")} · ${quote.fareAmd} ֏`
    : serviceConfig.copy.chooseDestination;

  const sheetContent = (
    <View style={styles.content}>
      <RouteBlock
        origin={origin ?? null}
        destination={destination ?? null}
        onPickupPress={() => undefined}
        onDestinationPress={() => undefined}
        onSwapPress={() => undefined}
      />
      {isIdle ? (
        <View style={styles.recentPlaces}>
          <View style={styles.recentPlaceRow}>
            <View style={styles.recentPlaceIcon} />
            <View style={styles.recentPlaceCopy}>
              <AppText style={styles.recentPlaceTitle}>Recent</AppText>
              <AppText style={styles.recentPlaceSubtitle}>No saved places</AppText>
            </View>
          </View>
        </View>
      ) : isQuoting ? (
        <View style={styles.skeletonList}>
          <View style={styles.skeletonRow} />
          <View style={styles.skeletonRow} />
          <View style={styles.skeletonRow} />
        </View>
      ) : isQuoted && quote ? (
        <VehicleList
          options={[]}
          selectedId={selectedOptionId}
          loading={false}
          error={null}
          empty={true}
          onSelect={handleSelectOption}
          onRetry={requestQuote}
        />
      ) : isError ? (
        <View style={styles.errorRow}>
          <AppText style={styles.errorText}>{quoteError ?? t("booking.noVehicles")}</AppText>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("booking.retry")}
            onPress={requestQuote}
            style={styles.retryButton}
            hitSlop={8}
          >
            <AppText style={styles.retryText}>{t("booking.retry")}</AppText>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  const footer = (
    <BookingFooter
      routeSummary={routeSummary}
      paymentMethod={paymentMethod}
      paymentLabel={t("payment.cash")}
      promoLabel="Promo"
      prefsLabel="Preferences"
      onPaymentPress={() => undefined}
      onPromoPress={() => undefined}
      onPrefsPress={() => undefined}
      onConfirmPress={handleConfirm}
      confirmLabel={confirmLabel}
      confirmDisabled={!isQuoted || !quote || !selectedOptionId}
      confirmLoading={isQuoting}
      fareAmd={isQuoted && quote ? quote.fareAmd : undefined}
    />
  );

  const snapPoints = isIdle ? ["%35"] : ["%35", "%65", "%90"];
  const index = isIdle ? 0 : 1;

  return (
    <View style={styles.container}>
      {mapContent}
      <BookingSheet
        visible
        snapPoints={snapPoints}
        index={index}
        content={sheetContent}
        footer={footer}
        handleColor={tokens.colors.muted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  recentPlaces: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  recentPlaceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  recentPlaceIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#F3F4F6",
  },
  recentPlaceCopy: {
    flex: 1,
  },
  recentPlaceTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
  },
  recentPlaceSubtitle: {
    fontSize: 12,
    color: "#6B7280",
  },
  skeletonList: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  skeletonRow: {
    height: 72,
    borderRadius: 12,
    backgroundColor: "#F3F4F6",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 14,
    color: "#DC2626",
  },
  retryButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F3F4F6",
  },
  retryText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#111827",
  },
});
