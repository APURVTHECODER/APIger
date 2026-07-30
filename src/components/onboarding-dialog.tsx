import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/lib/error-tracking";

export function OnboardingDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState<{
    name: string;
    slug: string;
    target_api_url: string;
    openapi_spec: string;
  }>({
    name: "",
    slug: "",
    target_api_url: "",
    openapi_spec: "",
  });
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to create a project");

      const { error: insertError } = await supabase.from("projects").insert({
        name: formData.name,
        slug: formData.slug,
        target_api_url: formData.target_api_url,
        openapi_spec: JSON.parse(formData.openapi_spec) as any,
        user_id: user.id,
      } as any);

      if (insertError) throw insertError;

      trackEvent("project_created", { name: formData.name });
      setIsOpen(false);
      setFormData({ name: "", slug: "", target_api_url: "", openapi_spec: "" });
      
      // Refresh the page to show the new project
      window.location.reload();
    } catch (err: any) {
      setError(err.message || "Failed to create project");
    } finally {
      setLoading(false);
    }
  };

  const generateSlug = (name: string) => {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  };

  const handleNameChange = (value: string) => {
    setFormData({ ...formData, name: value, slug: generateSlug(value) });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <Plus className="size-4" />
          Create Project
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-ok" />
            Create your first project
          </DialogTitle>
          <DialogDescription>
            Add an API to monitor by providing its OpenAPI specification and upstream URL.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          <div className="space-y-2">
            <Label htmlFor="name">Project Name</Label>
            <Input
              id="name"
              placeholder="My API"
              value={formData.name}
              onChange={(e) => handleNameChange(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="slug">Slug</Label>
            <Input
              id="slug"
              placeholder="my-api"
              value={formData.slug}
              onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
              required
              pattern="[a-z0-9-]+"
              title="Only lowercase letters, numbers, and hyphens"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="url">Target API URL</Label>
            <Input
              id="url"
              type="url"
              placeholder="https://api.example.com"
              value={formData.target_api_url}
              onChange={(e) => setFormData({ ...formData, target_api_url: e.target.value })}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="spec">OpenAPI Specification (JSON)</Label>
            <Textarea
              id="spec"
              placeholder='{"openapi":"3.0.0","info":{"title":"My API","version":"1.0.0"},...}'
              value={formData.openapi_spec}
              onChange={(e) => setFormData({ ...formData, openapi_spec: e.target.value })}
              required
              rows={6}
              className="font-mono text-xs"
            />
          </div>
          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Creating project..." : "Create Project"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
