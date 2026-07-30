// Alerting system for drift events
// Can be extended with Slack, Email, PagerDuty integrations

export interface AlertConfig {
  enabled: boolean;
  slackWebhookUrl?: string;
  emailRecipient?: string;
  minSeverity?: 'high' | 'medium' | 'low';
}

export interface DriftAlert {
  projectId: string;
  projectName: string;
  method: string;
  endpoint: string;
  severity: string;
  message: string;
  timestamp: string;
}

export async function sendSlackAlert(alert: DriftAlert, webhookUrl: string) {
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `🚨 API Drift Detected`,
        attachments: [
          {
            color: alert.severity === 'high' ? 'danger' : alert.severity === 'medium' ? 'warning' : 'good',
            fields: [
              { title: 'Project', value: alert.projectName, short: true },
              { title: 'Severity', value: alert.severity.toUpperCase(), short: true },
              { title: 'Method', value: alert.method, short: true },
              { title: 'Endpoint', value: alert.endpoint, short: true },
              { title: 'Message', value: alert.message, short: false },
            ],
            footer: `DriftGuard • ${new Date(alert.timestamp).toLocaleString()}`,
          },
        ],
      }),
    });
    
    if (!response.ok) {
      throw new Error(`Slack webhook failed: ${response.statusText}`);
    }
  } catch (error) {
    console.error('Failed to send Slack alert:', error);
  }
}

export async function sendEmailAlert(alert: DriftAlert, recipient: string) {
  // Email sending would require a backend service
  // This is a placeholder for future implementation
  console.log('Email alert would be sent to:', recipient, alert);
  
  // In production, integrate with:
  // - SendGrid, Mailgun, AWS SES
  // - Supabase Edge Functions
  // - Resend, etc.
}

export function shouldAlert(driftEvent: any, config: AlertConfig): boolean {
  if (!config.enabled) return false;
  
  const severityRank = { high: 0, medium: 1, low: 2 };
  const minRank = config.minSeverity ? severityRank[config.minSeverity] : 0;
  const eventRank = severityRank[driftEvent.severity as keyof typeof severityRank] || 2;
  
  return eventRank <= minRank;
}

export async function triggerAlert(driftEvent: any, projectName: string, config: AlertConfig) {
  if (!shouldAlert(driftEvent, config)) return;

  const alert: DriftAlert = {
    projectId: driftEvent.project_id,
    projectName,
    method: driftEvent.method,
    endpoint: driftEvent.endpoint,
    severity: driftEvent.severity,
    message: driftEvent.message,
    timestamp: driftEvent.created_at,
  };

  if (config.slackWebhookUrl) {
    await sendSlackAlert(alert, config.slackWebhookUrl);
  }

  if (config.emailRecipient) {
    await sendEmailAlert(alert, config.emailRecipient);
  }
}
