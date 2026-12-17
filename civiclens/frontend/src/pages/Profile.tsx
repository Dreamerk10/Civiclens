import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Award, Bot, Check, Copy, LogOut, Moon, Server, Shield, Sun, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api, getServerUrl, setServerUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { initials } from "@/lib/utils";
import type { Health, UserSegment } from "@/lib/types";

export function ProfilePage() {
  const { user, logout, refreshUser } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [server, setServer] = useState(getServerUrl());
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const [ward, setWard] = useState(user?.ward ?? "Ward 9");
  const [city, setCity] = useState(user?.city ?? "Raipur");
  const [stateName, setStateName] = useState(user?.state ?? "Chhattisgarh");
  const [segment, setSegment] = useState<UserSegment>(user?.segment ?? "individual");
  const [orgName, setOrgName] = useState(user?.org_name ?? "");
  const [publicAnon, setPublicAnon] = useState(user?.public_anonymous ?? false);
  const [savingProfile, setSavingProfile] = useState(false);

  async function saveIdentity(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await api.updateMe({
        ward,
        city,
        state: stateName,
        segment,
        org_name: orgName,
        public_anonymous: publicAnon,
      });
      await refreshUser();
      toast.success("Civic profile & privacy settings updated");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function test() {
    setTesting(true);
    setFailed(null);
    setHealth(null);
    setServerUrl(server);
    try {
      setHealth(await api.health());
      toast.success("Connected to server");
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  if (!user) return null;
  return (
    <>
      <PageHeader eyebrow="Account" title="Profile" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardContent className="flex items-center gap-4">
            <span className="grid size-[68px] place-items-center rounded-full bg-gradient-to-br from-teal-400 to-teal-700 font-display text-2xl font-extrabold text-white shadow-lg shadow-teal-500/30">{initials(user.name)}</span>
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-extrabold">{user.name}</p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone="primary" className="capitalize">{user.role}</Badge>
                {user.tier_label && <Badge tone="success"><Award /> {user.tier_label} · {user.points_balance ?? 0} pts</Badge>}
                {user.department && <Badge>{user.department.name}</Badge>}
              </div>
              {user.referral_code && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(`${window.location.origin}/register?ref=${user.referral_code}`).catch(() => {});
                    toast.success(`Referral code ${user.referral_code} copied (+25 pts/friend)`);
                  }}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 font-mono text-xs font-semibold hover:bg-primary-soft hover:text-primary"
                >
                  <Copy className="size-3" /> Invite code: {user.referral_code}
                </button>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>Choose how CivicLens looks on this device.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Segmented<"light" | "dark"> value={theme} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">{theme === "dark" ? <Moon className="size-3.5" /> : <Sun className="size-3.5" />} Saved on this device</p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2"><Shield className="size-4 text-primary" /> Civic Identity & Privacy</CardTitle>
              <CardDescription>Controls your hyperlocal leaderboard group and anonymous display protection.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveIdentity} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="prof-ward">Ward</Label>
                  <Input id="prof-ward" value={ward} onChange={(e) => setWard(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="prof-city">City</Label>
                  <Input id="prof-city" value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="prof-state">State</Label>
                  <Input id="prof-state" value={stateName} onChange={(e) => setStateName(e.target.value)} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="prof-seg">Leaderboard segment</Label>
                  <Select id="prof-seg" value={segment} onChange={(e) => setSegment(e.target.value as UserSegment)}>
                    <option value="individual">Individual Citizen</option>
                    <option value="school">School / College / NSS</option>
                    <option value="company">Company</option>
                    <option value="rwa">RWA / Apartment</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="prof-org">Organization / School / RWA name</Label>
                  <Input id="prof-org" value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Optional group name" />
                </div>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border bg-muted/40 px-4 py-3 text-sm">
                <span>
                  <span className="block font-semibold">Anonymous public profile (Student/Privacy Safe)</span>
                  <span className="text-xs text-muted-foreground">Masks your name as Citizen #{user.id} on public leaderboards & impact cards.</span>
                </span>
                <input
                  type="checkbox"
                  checked={publicAnon}
                  onChange={(e) => setPublicAnon(e.target.checked)}
                  className="size-4 accent-primary"
                />
              </label>
              <Button type="submit" loading={savingProfile}>Save civic settings</Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2"><Server className="size-4 text-muted-foreground" /> Server</CardTitle>
              <CardDescription>Where the app finds its backend, for example https://civiclens-api.onrender.com</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="srv">API address</Label>
              <div className="flex gap-2">
                <Input id="srv" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://civiclens-api.onrender.com" inputMode="url" autoCapitalize="none" autoCorrect="off" />
                <Button variant="outline" onClick={test} loading={testing}>Test</Button>
              </div>
            </div>
            {health && (
              <div className="space-y-2 rounded-2xl bg-success-soft/60 p-4 text-sm">
                <p className="flex items-center gap-2 font-medium text-success"><Wifi className="size-4" /> Server reachable</p>
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Bot className="size-4" />
                  {health.model_ready ? <>AI model loaded · {health.labels.length} classes</> : <>AI model not trained yet — reports go to the triage desk</>}
                  {health.model_ready && <Check className="size-4 text-success" />}
                </p>
              </div>
            )}
            {failed && <p role="alert" className="flex items-start gap-2 rounded-2xl bg-danger-soft px-4 py-3.5 text-sm text-danger"><WifiOff className="mt-0.5 size-4 shrink-0" /> {failed}</p>}
          </CardContent>
        </Card>
      </div>

      <Button variant="outline" size="lg" className="mt-6 w-full text-danger lg:w-auto" onClick={() => { logout(); navigate("/login", { replace: true }); }}>
        <LogOut /> Sign out
      </Button>
    </>
  );
}
