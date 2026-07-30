// Simple error tracking utility
// For production, integrate with Sentry or similar service

export function trackError(error: Error, context?: Record<string, any>) {
  console.error('[Error Tracking]', error, context);
  
  // In production, send to error tracking service
  if (typeof window !== 'undefined' && import.meta.env.VITE_SENTRY_DSN) {
    // Sentry integration would go here
    // Sentry.captureException(error, { extra: context });
  }
}

export function trackEvent(name: string, properties?: Record<string, any>) {
  console.log('[Event Tracking]', name, properties);
  
  // In production, send to analytics service
  if (typeof window !== 'undefined' && import.meta.env.VITE_ANALYTICS_ID) {
    // Analytics integration would go here
    // window.gtag('event', name, properties);
  }
}

// Global error handler
if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    trackError(event.error || new Error(event.message), {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    trackError(event.reason || new Error('Unhandled promise rejection'), {
      type: 'unhandledrejection',
    });
  });
}
