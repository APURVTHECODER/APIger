import { useState } from "react";
import { Plus, Sparkles, Link as LinkIcon, FileText, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/lib/error-tracking";
import { parseOpenApiSpec, fetchAndParseSpec } from "@/lib/openapi";

export function OnboardingDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [specInputMode, setSpecInputMode] = useState<"paste" | "url">("paste");
  
  const [specUrl, setSpecUrl] = useState("");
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

  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const handleFetchSpecUrl = async () => {
    if (!specUrl.trim()) return;
    setFetchingUrl(true);
    setError("");

    try {
      const { spec, raw } = await fetchAndParseSpec(specUrl.trim());
      setFormData((prev) => ({
        ...prev,
        openapi_spec: typeof spec === "object" ? JSON.stringify(spec, null, 2) : raw,
      }));
      toast.success("Successfully fetched and parsed OpenAPI spec from URL");
      setSpecInputMode("paste");
    } catch (err: any) {
      setError(err.message || "Failed to fetch spec from URL");
      toast.error(err.message || "Failed to fetch spec from URL");
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to create a project");

      // Parse spec (supports JSON and YAML)
      const parsedSpec = parseOpenApiSpec(formData.openapi_spec);

      const { error: insertError } = await supabase.from("projects").insert({
        name: formData.name,
        slug: formData.slug,
        target_api_url: formData.target_api_url,
        openapi_spec: parsedSpec as any,
        user_id: user.id,
      });

      if (insertError) throw insertError;

      trackEvent("project_created", { name: formData.name });
      
      // Reactive TanStack Query invalidation instead of full page reload
      await queryClient.invalidateQueries({ queryKey: ["projects"] });

      toast.success(`Project "${formData.name}" created successfully!`);

      // Reset state & close dialog
      setIsOpen(false);
      const createdSlug = formData.slug;
      setFormData({ name: "", slug: "", target_api_url: "", openapi_spec: "" });
      setSpecUrl("");

      // Navigate smoothly to the new project workspace
      navigate({ to: "/projects/$slug", params: { slug: createdSlug } });

    } catch (err: any) {
      setError(err.message || "Failed to create project");
      toast.error(err.message || "Failed to create project");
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
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-ok" />
            Create your API project
          </DialogTitle>
          <DialogDescription>
            Add an API service to monitor by providing its OpenAPI specification and target URL.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="name">Project Name</Label>
              <Input
                id="name"
                placeholder="Payments Core"
                value={formData.name}
                onChange={(e) => handleNameChange(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="slug">Slug</Label>
              <Input
                id="slug"
                placeholder="payments-core"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                required
                pattern="[a-z0-9-]+"
                title="Only lowercase letters, numbers, and hyphens"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="url">Target API Base URL</Label>
            <Input
              id="url"
              type="url"
              placeholder="https://api.stripe.com"
              value={formData.target_api_url}
              onChange={(e) => setFormData({ ...formData, target_api_url: e.target.value })}
              required
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>OpenAPI Spec (JSON/YAML) or Postman Collection</Label>
            </div>

            <Tabs value={specInputMode} onValueChange={(v) => setSpecInputMode(v as "paste" | "url")}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="paste" className="gap-1.5 text-xs">
                  <FileText className="size-3.5" /> Direct Paste
                </TabsTrigger>
                <TabsTrigger value="url" className="gap-1.5 text-xs">
                  <LinkIcon className="size-3.5" /> Fetch from URL
                </TabsTrigger>
              </TabsList>

              <TabsContent value="paste" className="pt-2">
                <Textarea
                  id="spec"
                  placeholder="Paste OpenAPI spec (JSON/YAML) or Postman Collection JSON here... We'll automatically detect and parse it."
                  value={formData.openapi_spec}
                  onChange={(e) => setFormData({ ...formData, openapi_spec: e.target.value })}
                  required
                  rows={6}
                  className="font-mono text-xs"
                />
              </TabsContent>

              <TabsContent value="url" className="space-y-3 pt-2">
                <div className="flex gap-2">
                  <Input
                    type="url"
                    placeholder="https://api.example.com/openapi.json"
                    value={specUrl}
                    onChange={(e) => setSpecUrl(e.target.value)}
                    className="text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleFetchSpecUrl}
                    disabled={fetchingUrl || !specUrl.trim()}
                  >
                    {fetchingUrl ? (
                      <>
                        <Loader2 className="mr-1 size-3 animate-spin" /> Fetching...
                      </>
                    ) : (
                      "Import Spec"
                    )}
                  </Button>
                </div>
                {formData.openapi_spec && (
                  <p className="text-xs text-ok font-mono">
                    ✓ Spec imported successfully ({formData.openapi_spec.length} chars)
                  </p>
                )}
              </TabsContent>
            </Tabs>
          </div>

          {error && <p className="text-xs font-medium text-destructive">{error}</p>}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Creating Project..." : "Create Project & Start Monitoring"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
