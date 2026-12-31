package web

import (
	"strings"
	"testing"

	"appshome/internal/registry"
)

func TestWaypointResearchThroughGateway(t *testing.T) {
	apps, problems := registry.Discover("../..")
	var app registry.App
	for _, candidate := range apps {
		if candidate.Name == "waypoint" {
			app = candidate
		}
	}
	if app.Name == "" {
		t.Fatalf("Waypoint app missing: %v", problems)
	}

	model := &scripted{gate: make(chan struct{}), answer: func(system, prompt string) (string, error) {
		if strings.Contains(system, "team lead") {
			if !strings.Contains(prompt, "Onboarding can start after school enrollment") {
				return "", nil
			}
			if strings.Contains(system, "prioritized relocation checklist") {
				return `{"answer":"Agree on school timing before changing the move date.","checklist":[{"key":"school-terms","title":"Confirm school terms","owner":"Parent","offset":-90}]}`, nil
			}
			return `{"answer":"Ask the schools about intake dates.","scenarioUpdate":"Account for the intake dates.","checklist":[{"title":"Do not publish from chat","owner":"Parent"}]}`, nil
		}
		if strings.Contains(system, "direct advisor message") {
			if !strings.Contains(prompt, "Does onboarding overlap the school intake?") {
				return "", nil
			}
			return "Onboarding can start after school enrollment.", nil
		}
		if strings.Contains(system, "You are the Education advisor") {
			return `{"report":"Confirm the school start dates.","consult":{"to":"work","question":"Does onboarding overlap the school intake?"}}`, nil
		}
		return "Check school timing and transport.", nil
	}}
	s := backgroundServer(t, app, "../../apps/waypoint/site", model)
	reader := newKey(t, s, read("waypoint"))
	actor := newKey(t, s, act("waypoint"))
	const base = "/v1/apps/waypoint/"
	call := func(name, body, key string, code int, want string) {
		t.Helper()
		rec := gwBody(s, "POST", base+"actions/"+name, key, body)
		if rec.Code != code || !strings.Contains(rec.Body.String(), want) {
			t.Fatalf("%s: got %d %s, want %d %q", name, rec.Code, rec.Body, code, want)
		}
	}
	call("saveProfile", `{"id":"sample","profile":{"name":"Example","source":"US","destination":"India","year":"2029","moveDate":"2029-08-01"}}`, actor, 200, "sample")
	call("saveMilestone", `{"id":"sample","milestone":{"id":"records","title":"Request records","owner":"Parent","offset":-30}}`, actor, 200, "records")
	call("runScenario", `{"id":"sample"}`, reader, 403, "only read")
	call("askAdvisors", `{"id":"sample","question":"Which school term works?"}`, actor, 200, "queued")
	eventually(t, "three advisor calls started", func() bool { return model.count() == 3 })
	call("saveMilestone", `{"id":"sample","milestone":{"id":"records","done":true}}`, actor, 200, "true")
	close(model.gate)
	eventually(t, "chat answer without a checklist", func() bool {
		rec := gw(s, "GET", base+"compute/profile?id=sample", reader, nil)
		return rec.Code == 200 && strings.Contains(rec.Body.String(), "Ask the schools about intake dates") &&
			strings.Contains(rec.Body.String(), "Account for the intake dates") &&
			!strings.Contains(rec.Body.String(), "Do not publish from chat") &&
			strings.Contains(rec.Body.String(), `"checklistRunId":null`)
	})
	call("runScenario", `{"id":"sample","note":"Account for the intake dates."}`, actor, 200, "queued")
	eventually(t, "team answer persisted", func() bool {
		rec := gw(s, "GET", base+"compute/profile?id=sample", reader, nil)
		return rec.Code == 200 && strings.Contains(rec.Body.String(), "Agree on school timing") &&
			strings.Contains(rec.Body.String(), "Confirm school terms") && strings.Contains(rec.Body.String(), `"checklist":[`) &&
			strings.Contains(rec.Body.String(), `"scheduledDate":"2029-07-02"`) &&
			strings.Contains(rec.Body.String(), `"done":true`)
	})
	if calls := model.count(); calls != 16 {
		t.Errorf("got %d model calls, want six reports, a peer reply and a synthesis per workflow", calls)
	}
}
