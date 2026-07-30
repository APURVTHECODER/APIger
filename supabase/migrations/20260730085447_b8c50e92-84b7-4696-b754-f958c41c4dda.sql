CREATE TABLE public.projects (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  target_api_url TEXT NOT NULL,
  openapi_spec JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX projects_created_at_idx ON public.projects (created_at DESC);

CREATE TABLE public.drift_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status_code INTEGER,
  severity TEXT NOT NULL DEFAULT 'high',
  instance_path TEXT,
  expected_type TEXT,
  actual_value TEXT,
  message TEXT NOT NULL,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX drift_events_project_created_idx ON public.drift_events (project_id, created_at DESC);
CREATE INDEX drift_events_project_endpoint_method_idx ON public.drift_events (project_id, endpoint, method);
CREATE INDEX drift_events_severity_created_idx ON public.drift_events (severity, created_at DESC);

GRANT SELECT ON public.projects TO anon, authenticated;
GRANT ALL ON public.projects TO service_role;
GRANT SELECT ON public.drift_events TO anon, authenticated;
GRANT ALL ON public.drift_events TO service_role;

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drift_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Projects are publicly readable" ON public.projects FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Drift events are publicly readable" ON public.drift_events FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER projects_set_updated_at
BEFORE UPDATE ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.projects (id, name, slug, target_api_url, openapi_spec) VALUES
('11111111-1111-4111-8111-111111111111', 'Payments Core', 'payments-core', 'https://jsonplaceholder.typicode.com',
'{"openapi":"3.1.0","info":{"title":"Payments Core API","version":"2.4.1","description":"Ledger, charges and payouts for the platform."},"servers":[{"url":"https://api.acme.dev"}],"paths":{"/charges":{"get":{"operationId":"listCharges","summary":"List charges","responses":{"200":{"description":"A page of charges","content":{"application/json":{"schema":{"type":"object","required":["data","has_more"],"properties":{"data":{"type":"array","items":{"$ref":"#/components/schemas/Charge"}},"has_more":{"type":"boolean"}}}}}}}},"post":{"operationId":"createCharge","summary":"Create a charge","responses":{"201":{"description":"Charge created","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Charge"}}}}}}},"/charges/{id}":{"get":{"operationId":"getCharge","summary":"Retrieve a charge","responses":{"200":{"description":"A charge","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Charge"}}}}}}},"/payouts":{"get":{"operationId":"listPayouts","summary":"List payouts","responses":{"200":{"description":"A page of payouts","content":{"application/json":{"schema":{"type":"object","required":["data"],"properties":{"data":{"type":"array","items":{"$ref":"#/components/schemas/Payout"}}}}}}}}}}},"components":{"schemas":{"Charge":{"type":"object","required":["id","amount","currency","status","created_at"],"properties":{"id":{"type":"string"},"amount":{"type":"integer"},"currency":{"type":"string","enum":["usd","eur","gbp"]},"status":{"type":"string","enum":["pending","succeeded","failed"]},"customer_email":{"type":"string","format":"email"},"created_at":{"type":"string","format":"date-time"}}},"Payout":{"type":"object","required":["id","amount","arrival_date"],"properties":{"id":{"type":"string"},"amount":{"type":"integer"},"arrival_date":{"type":"string","format":"date"}}}}}}'::jsonb),
('22222222-2222-4222-8222-222222222222', 'Identity Gateway', 'identity-gateway', 'https://jsonplaceholder.typicode.com',
'{"openapi":"3.1.0","info":{"title":"Identity Gateway API","version":"1.9.0","description":"Sessions, users and org membership."},"servers":[{"url":"https://id.acme.dev"}],"paths":{"/users":{"get":{"operationId":"listUsers","summary":"List users","responses":{"200":{"description":"Users","content":{"application/json":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/User"}}}}}}}},"/sessions":{"post":{"operationId":"createSession","summary":"Create a session","responses":{"201":{"description":"Session","content":{"application/json":{"schema":{"type":"object","required":["token","expires_at"],"properties":{"token":{"type":"string"},"expires_at":{"type":"string","format":"date-time"}}}}}}}}}},"components":{"schemas":{"User":{"type":"object","required":["id","email","role"],"properties":{"id":{"type":"integer"},"email":{"type":"string","format":"email"},"role":{"type":"string","enum":["owner","admin","member"]},"last_seen_at":{"type":"string","format":"date-time"}}}}}}'::jsonb);

INSERT INTO public.drift_events (project_id, method, endpoint, status_code, severity, instance_path, expected_type, actual_value, message, latency_ms, created_at) VALUES
('11111111-1111-4111-8111-111111111111','GET','/charges',200,'high','/data/0/amount','integer','"4200"','Type mismatch: expected integer, upstream returned string',142, now() - interval '4 minutes'),
('11111111-1111-4111-8111-111111111111','GET','/charges',200,'high','/data/3/currency','enum(usd,eur,gbp)','"CHF"','Value not permitted by enum constraint',118, now() - interval '19 minutes'),
('11111111-1111-4111-8111-111111111111','GET','/charges/{id}',200,'medium','/customer_email','format:email','"not-an-email"','String does not match required format "email"',96, now() - interval '52 minutes'),
('11111111-1111-4111-8111-111111111111','POST','/charges',201,'high','/created_at','required','undefined','Required property "created_at" missing from response payload',204, now() - interval '2 hours'),
('11111111-1111-4111-8111-111111111111','GET','/payouts',200,'low','/data/0/arrival_date','format:date','"2026-13-45"','String does not match required format "date"',87, now() - interval '5 hours'),
('11111111-1111-4111-8111-111111111111','GET','/charges',200,'medium','/has_more','boolean','"false"','Type mismatch: expected boolean, upstream returned string',131, now() - interval '9 hours'),
('11111111-1111-4111-8111-111111111111','GET','/charges',200,'high','/data/1/status','enum(pending,succeeded,failed)','"processing"','Value not permitted by enum constraint',124, now() - interval '1 day'),
('22222222-2222-4222-8222-222222222222','GET','/users',200,'high','/0/id','integer','"usr_8812"','Type mismatch: expected integer, upstream returned string',73, now() - interval '11 minutes'),
('22222222-2222-4222-8222-222222222222','GET','/users',200,'medium','/2/role','enum(owner,admin,member)','"billing"','Value not permitted by enum constraint',69, now() - interval '3 hours'),
('22222222-2222-4222-8222-222222222222','POST','/sessions',201,'high','/expires_at','required','undefined','Required property "expires_at" missing from response payload',158, now() - interval '7 hours'),
('22222222-2222-4222-8222-222222222222','GET','/users',200,'low','/1/last_seen_at','format:date-time','"yesterday"','String does not match required format "date-time"',65, now() - interval '2 days');