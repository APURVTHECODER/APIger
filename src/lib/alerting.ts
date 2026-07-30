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
  const apiKey = typeof process !== "undefined" ? process.env.RESEND_API_KEY : undefined;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; borderRadius: 8px; overflow: hidden;">
      <div style="background-color: #0f172a; padding: 16px 20px; color: #ffffff;">
        <h2 style="margin: 0; font-size: 16px; font-weight: 600;">🚨 DriftGuard Alert: Contract Violation</h2>
      </div>
      <div style="padding: 20px; background-color: #ffffff; color: #1e293b;">
        <p style="margin-top: 0; font-size: 14px; color: #64748b;">
          A contract drift event was detected for project <strong>${alert.projectName}</strong>.
        </p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">
          <tr>
            <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-weight: 500;">Severity</td>
            <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-transform: uppercase; font-weight: 600; color: ${
              alert.severity === 'high' ? '#ef4444' : alert.severity === 'medium' ? '#eab308' : '#3b82f6'
            };">${alert.severity}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-weight: 500;">Method & Endpoint</td>
            <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-family: monospace;">${alert.method} ${alert.endpoint}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-weight: 500;">Details</td>
            <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">${alert.message}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b; font-weight: 500;">Observed At</td>
            <td style="padding: 8px 0; font-family: monospace;">${new Date(alert.timestamp).toUTCString()}</td>
          </tr>
        </table>
        <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #f1f5f9; font-size: 11px; color: #94a3b8;">
          DriftGuard Automated API Security & Monitoring System
        </div>
      </div>
    </div>
  `;

  if (!apiKey) {
    console.log(`[DriftGuard Email Alert] RESEND_API_KEY not configured. Simulated send to ${recipient}:`, alert);
    return;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "DriftGuard <alerts@driftguard.dev>",
        to: [recipient],
        subject: `[${alert.severity.toUpperCase()}] API Drift in ${alert.projectName}: ${alert.method} ${alert.endpoint}`,
        html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Resend HTTP error ${res.status}: ${errText}`);
    }
  } catch (error) {
    console.error("Failed to deliver email alert via Resend:", error);
  }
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
