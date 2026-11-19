import { useCallback, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

const SITE_KEY = "0x4AAAAAAGBHrTovNgJRgB94";

const HTML = `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<style>html,body{margin:0;background:transparent}</style>
</head><body>
<div class="cf-turnstile"
     data-sitekey="${SITE_KEY}"
     data-size="invisible"
     data-callback="onToken"
     data-error-callback="onError"></div>
<script>
function onToken(token){ window.ReactNativeWebView.postMessage(JSON.stringify({type:"token",token})); }
function onError(code){ window.ReactNativeWebView.postMessage(JSON.stringify({type:"error",code:String(code)})); }
function onExpire(){ window.ReactNativeWebView.postMessage(JSON.stringify({type:"expired"})); }
window.onload=function(){
  var el=document.querySelector(".cf-turnstile");
  if(el){ el.setAttribute("data-callback","onToken"); el.setAttribute("data-error-callback","onError"); el.setAttribute("data-expired-callback","onExpire"); }
};
</script>
</body></html>`;

type Props = {
  onToken: (token: string) => void;
  onError?: (message: string) => void;
};

export function TurnstileChallenge({ onToken, onError }: Props) {
  const widgetRef = useRef<WebView>(null);

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const msg = JSON.parse(event.nativeEvent.data) as {
          type?: string;
          token?: string;
          code?: string;
        };
        if (msg.type === "token" && typeof msg.token === "string") {
          onToken(msg.token);
        } else if (msg.type === "error" || msg.type === "expired") {
          onError?.(msg.code ?? msg.type);
        }
      } catch {
        // ignore malformed bridge messages
      }
    },
    [onToken, onError],
  );

  return (
    <View style={styles.container} pointerEvents="none">
      <WebView
        ref={widgetRef}
        source={{ html: HTML }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        originWhitelist={["*"]}
        onMessage={handleMessage}
        scrollEnabled={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: 0, height: 0, overflow: "hidden" },
  webview: { width: 1, height: 1, opacity: 0 },
});
