import React, { useEffect } from "react";
import { Provider } from "react-redux";
import { hydrateActiveTrip, hydrateTripHistory, store } from "@/store/store";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { LanguageProvider } from "@/services/language";
import { AppThemeProvider } from "@/services/theme";
import { ConnectivityProvider } from "@/services/connectivity";

const Layout = ({ children }: { children: React.ReactNode }) => {
  useEffect(() => {
    void Promise.allSettled([hydrateTripHistory(), hydrateActiveTrip()]);
  }, []);

  return (
    <Provider store={store}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <LanguageProvider>
          <AppThemeProvider>
            <ConnectivityProvider>
              {children}
            </ConnectivityProvider>
          </AppThemeProvider>
        </LanguageProvider>
      </GestureHandlerRootView>
    </Provider>
  );
};

export default Layout;
