# DriftGuard Deployment Guide

## Prerequisites

- Supabase account with project created
- Vercel account (or alternative hosting)
- Domain name (optional)

## Step 1: Database Setup

### Run Migration in Supabase

1. Go to your Supabase project dashboard
2. Navigate to SQL Editor
3. Run the migration file: `supabase/migrations/20260730102200_add_user_ownership.sql`

This adds:
- User ownership to projects table
- Secure RLS policies for multi-tenancy
- User-specific data access

### Enable Email Confirmation (Optional)

In Supabase Dashboard → Authentication → Settings:
- Enable "Confirm email" for production
- Configure email templates

## Step 2: Environment Variables

### Local Development

Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Fill in your Supabase credentials from the Supabase dashboard.

### Production (Vercel)

Set these environment variables in Vercel project settings:

```
SUPABASE_PROJECT_ID=your_project_id
SUPABASE_PUBLISHABLE_KEY=your_publishable_key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
VITE_SUPABASE_PROJECT_ID=your_project_id
VITE_SUPABASE_PUBLISHABLE_KEY=your_publishable_key
VITE_SUPABASE_URL=https://your-project.supabase.co
```

**Important:** Never commit `.env` files. Use `.env.example` as a template.

## Step 3: Deploy to Vercel

### Option A: Vercel CLI

```bash
npm install -g vercel
vercel login
vercel
```

### Option B: Vercel Dashboard

1. Import your GitHub repository
2. Vercel will detect the framework automatically
3. Configure environment variables
4. Deploy

### Build Settings

Vercel will use these settings from `vercel.json`:
- Build Command: `npm run build`
- Output Directory: `.output`
- Framework: Vite

## Step 4: Post-Deployment

### Test Authentication

1. Open your deployed site
2. Click "Sign in"
3. Test sign up with a new email
4. Verify email confirmation (if enabled)
5. Test sign in

### Test Data Isolation

1. Create a project as User A
2. Sign out and sign in as User B
3. Verify User B cannot see User A's projects
4. Verify RLS policies are working

### Configure Custom Domain (Optional)

In Vercel project settings:
1. Add your custom domain
2. Update DNS records
3. Enable SSL (automatic)

## Alternative Deployments

### Netlify

```bash
npm install -g netlify-cli
netlify login
netlify deploy --prod
```

### Cloudflare Pages

```bash
npm run build
npx wrangler pages deploy .output
```

### Self-Hosted

Build the project:
```bash
npm run build
```

Serve with Node.js:
```bash
node .output/server/index.mjs
```

Or use a reverse proxy like Nginx.

## Security Checklist

- [ ] RLS policies enabled on all tables
- [ ] Service role key never exposed to client
- [ ] Email confirmation enabled (production)
- [ ] Custom domain with SSL
- [ ] Rate limiting configured
- [ ] Security headers set
- [ ] Environment variables secured
- [ ] Database backups enabled
- [ ] Monitoring/alerting configured

## Monitoring

### Recommended Tools

- **Sentry**: Error tracking
- **LogRocket**: Session replay
- **Vercel Analytics**: Performance monitoring
- **Supabase Logs**: Database monitoring

### Set Up Error Tracking

Add Sentry to `.env`:
```
VITE_SENTRY_DSN=your_sentry_dsn
```

Install Sentry SDK:
```bash
npm install @sentry/react
```

## Scaling Considerations

### When to Upgrade Supabase

- >50 concurrent users
- >8GB database storage
- Need daily backups

### When to Add CDN

- High traffic from multiple regions
- Static asset delivery optimization

### When to Add Load Balancer

- Single server can't handle traffic
- Need high availability

## Troubleshooting

### Build Fails

- Check Node.js version (use 18+)
- Clear cache: `rm -rf node_modules .tanstack`
- Verify environment variables

### Auth Not Working

- Check Supabase URL and keys
- Verify email confirmation settings
- Check browser console for errors

### Database Errors

- Run migrations in Supabase SQL Editor
- Check RLS policies
- Verify service role key permissions

## Cost Estimates

### Beta Stage (Free Tier)
- Supabase Free: $0
- Vercel Hobby: $0
- **Total: $0/month**

### Production Stage
- Supabase Pro: $25/month
- Vercel Pro: $20/month
- Domain: $10/year
- **Total: ~$45/month**

### Enterprise Stage
- Managed PostgreSQL: $60+/month
- Premium hosting: $100+/month
- Monitoring tools: $50+/month
- **Total: $200+/month**

## Support

For issues:
1. Check Supabase logs
2. Check Vercel deployment logs
3. Review browser console
4. Check this guide's troubleshooting section
