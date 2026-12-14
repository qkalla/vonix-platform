import React from "react";
import renderer, { act } from "react-test-renderer";
import { Provider } from "react-redux";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppThemeProvider } from "@/services/theme";
import { ConnectivityProvider } from "@/services/connectivity";
import { LanguageProvider } from "@/services/language";
import { store } from "@/store/store";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";

jest.mock("@gorhom/bottom-sheet", () => {
  const React = require("react");
  const { View } = require("react-native");
  const snapToIndex = jest.fn();
  const BottomSheet = React.forwardRef((props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      snapToIndex,
      expand: jest.fn(),
      collapse: jest.fn(),
      close: jest.fn(),
      forceClose: jest.fn(),
    }));
    return React.createElement(View, null, props.children);
  });
  const BottomSheetScrollView = (props: any) =>
    React.createElement(View, null, props.children);
  return {
    __esModule: true,
    default: BottomSheet,
    BottomSheetScrollView,
    __snapToIndexSpy: snapToIndex,
  };
});

jest.mock("@maplibre/maplibre-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  const Stub = (props: any) =>
    React.createElement(View, { style: props?.style }, props?.children);
  return new Proxy(
    {},
    { get: (_t, prop) => (prop === "__esModule" ? true : Stub) },
  );
});

jest.mock("react-native-reanimated", () => {
  const { View, Text, ScrollView, Image } = require("react-native");
  return {
    __esModule: true,
    default: {
      View,
      Text,
      ScrollView,
      Image,
      createAnimatedComponent: (c: any) => c,
    },
    useSharedValue: (value: any) => ({ value }),
    useAnimatedStyle: () => ({}),
    withSpring: (value: any) => value,
    withTiming: (value: any) => value,
    withRepeat: (value: any) => value,
    cancelAnimation: () => undefined,
    Easing: new Proxy({}, { get: () => () => 0 }),
  };
});

jest.mock("expo-router", () => {
  const React = require("react");
  const base: Record<string, unknown> = {
    useFocusEffect: (cb: any) => {
      React.useEffect(() => cb(), [cb]);
    },
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      reset: jest.fn(),
      setOptions: jest.fn(),
    }),
    useRouter: () => ({
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      setParams: jest.fn(),
      canGoBack: () => false,
    }),
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  };
  return new Proxy(base, {
    get: (t, prop) => (prop in t ? t[prop as string] : () => null),
  });
});

jest.mock("expo-location", () => ({
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 40.18, longitude: 44.51 },
  })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({
    status: "granted",
  })),
  watchPositionAsync: jest.fn(async () => ({ remove: () => {} })),
  hasServicesEnabledAsync: jest.fn(async () => true),
}));

const { __snapToIndexSpy } = require("@gorhom/bottom-sheet") as {
  __snapToIndexSpy: jest.Mock;
};

describe("ServiceBookingScreen smoke", () => {
  beforeAll(() => {
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
      text: async () => "",
    })) as unknown as typeof fetch;
  });

  beforeEach(() => {
    __snapToIndexSpy.mockClear();
  });

  it("opens the ride booking screen without crashing and snaps the sheet", async () => {
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 44, bottom: 34, left: 0, right: 0 } }}>
          <Provider store={store}>
            <ConnectivityProvider>
              <LanguageProvider>
                <AppThemeProvider>
                  <ServiceBookingScreen service="taxi" title="Ride" />
                </AppThemeProvider>
              </LanguageProvider>
            </ConnectivityProvider>
          </Provider>
        </SafeAreaProvider>,
      );
    });
    expect(tree?.toJSON()).toBeTruthy();
    // Regression guard for H1: the mount effect drives the sheet through the
    // v5 imperative API. `.snapTo()` does not exist in @gorhom/bottom-sheet
    // v5 (only `snapToIndex`), which crashed Release builds on open.
    expect(__snapToIndexSpy).toHaveBeenCalled();
    await act(async () => {
      tree?.unmount();
    });
  });
});
