declare global {
  interface Window {
    gtag?: (command: 'event', eventName: string) => void;
  }
}

export function trackSearchWithoutResults() {
  window.gtag?.('event', 'search_no_results');
}
