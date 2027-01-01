package web

import (
	"encoding/json"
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
	// Seed an existing scenario above the old shared chat limit.
	seed := `{"id":"sample","name":"Example","source":"US","destination":"India","year":"2029","moveDate":"2029-08-01","messages":[{"text":"Old conversation","state":"answered","answer":"` +
		strings.Repeat("x", 58000) + `"}]}`
	if rec := do(s, "PUT", "/_api/data/p-sample", "waypoint", seed, nil); rec.Code != 200 {
		t.Fatal(rec.Body)
	}
	call("saveMilestone", `{"id":"sample","milestone":{"id":"records","title":"Request records","owner":"Parent","offset":-30}}`, actor, 200, "records")
	call("runScenario", `{"id":"sample"}`, reader, 403, "only read")
	call("askAdvisors", `{"id":"sample","question":"Which school term works?"}`, actor, 200, "queued")
	eventually(t, "three advisor calls started", func() bool { return model.count() == 3 })
	call("saveMilestone", `{"id":"sample","milestone":{"id":"records","done":true}}`, actor, 200, "true")
	close(model.gate)
	eventually(t, "chat answer without a checklist", func() bool {
		rec := gw(s, "GET", base+"compute/profile?id=sample", reader, nil)
		return rec.Code == 200 && strings.Contains(rec.Body.String(), "Ask the schools about intake dates") &&
			strings.Contains(rec.Body.String(), "Old conversation") &&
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
	rec := gw(s, "GET", base+"compute/profile?id=sample", reader, nil)
	var ready struct {
		DraftRunID string `json:"draftRunId"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &ready); err != nil || ready.DraftRunID == "" {
		t.Fatalf("missing draft ID: %s, %v", rec.Body, err)
	}
	call("acceptPlanDraft", `{"id":"sample","runId":"`+ready.DraftRunID+`"}`, actor, 200, "milestones")
	if calls := model.count(); calls != 16 {
		t.Errorf("got %d model calls, want six reports, a peer reply and a synthesis per workflow", calls)
	}
}

func TestWaypointDecisionResumesScenarioPlanning(t *testing.T) {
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
	model := &scripted{answer: func(system, prompt string) (string, error) {
		switch {
		case strings.Contains(system, "You are the Education advisor"):
			return `{"report":"School terms constrain arrival.","question":"Can the start date move?"}`, nil
		case strings.Contains(system, "You are the Employment advisor") && strings.Contains(prompt, "Can the start date move?"):
			return `{"report":"Transfer dates are uncertain.","reply":"The start may precede intake."}`, nil
		case strings.Contains(system, "You coordinate the relocation") && strings.Contains(prompt, "The start may precede intake."):
			return `{"summary":"Timing conflict","decision":{"question":"Can one parent move first?","options":[{"label":"Move together"},{"label":"Stagger the move"}]}}`, nil
		case strings.Contains(system, "You lead the scenario run") && strings.Contains(prompt, "Stagger the move"):
			return `{"answer":"Schedule a staggered move.","checklist":[{"title":"Request school records","owner":"Parent","offset":-90}]}`, nil
		}
		return "", nil
	}}
	s := backgroundServer(t, app, "../../apps/waypoint/site", model)
	reader := newKey(t, s, read("waypoint"))
	actor := newKey(t, s, act("waypoint"))
	const base = "/v1/apps/waypoint/"
	if rec := gwBody(s, "POST", base+"actions/saveProfile", actor, `{"id":"case","profile":{"name":"Example","source":"US","destination":"India","year":"2029","moveDate":"2029-08-01"}}`); rec.Code != 200 {
		t.Fatal(rec.Body)
	}
	var decisionID string
	eventually(t, "a persistent family decision", func() bool {
		rec := gw(s, "GET", base+"compute/profile?id=case", reader, nil)
		var profile struct {
			Planning struct {
				Phase     string
				Decisions []struct{ ID, Question string }
			}
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &profile) != nil || profile.Planning.Phase != "decision" || len(profile.Planning.Decisions) != 1 {
			return false
		}
		decisionID = profile.Planning.Decisions[0].ID
		return profile.Planning.Decisions[0].Question == "Can one parent move first?"
	})
	if model.count() != 3 {
		t.Fatalf("wanted three calls before the decision, got %d", model.count())
	}
	body := `{"id":"case","decisionId":"` + decisionID + `","optionId":"option-2"}`
	if rec := gwBody(s, "POST", base+"actions/answerDecision", reader, body); rec.Code != 403 {
		t.Fatalf("reader should not be able to answer a decision: %d %s", rec.Code, rec.Body)
	}
	if rec := gwBody(s, "POST", base+"actions/answerDecision", actor, body); rec.Code != 200 {
		t.Fatal(rec.Body)
	}
	eventually(t, "a dated draft from the saved decision", func() bool {
		rec := gw(s, "GET", base+"compute/profile?id=case", reader, nil)
		return rec.Code == 200 && strings.Contains(rec.Body.String(), `"phase":"complete"`) &&
			strings.Contains(rec.Body.String(), `"scheduledDate":"2029-05-03"`) &&
			strings.Contains(rec.Body.String(), `"tasks":[]`)
	})
	if model.count() != 4 {
		t.Fatalf("the answer restarted research: %d model calls", model.count())
	}
}
