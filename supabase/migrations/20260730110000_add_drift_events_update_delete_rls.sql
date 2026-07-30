-- Add UPDATE and DELETE RLS policies for drift_events based on project ownership
-- Migration: 20260730110000_add_drift_events_update_delete_rls.sql

-- Enable UPDATE for users on drift_events of projects they own
CREATE POLICY "Users can update drift events of owned projects"
ON public.drift_events
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.projects
    WHERE projects.id = drift_events.project_id
    AND projects.user_id = auth.uid()
  )
);

-- Enable DELETE for users on drift_events of projects they own
CREATE POLICY "Users can delete drift events of owned projects"
ON public.drift_events
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.projects
    WHERE projects.id = drift_events.project_id
    AND projects.user_id = auth.uid()
  )
);
