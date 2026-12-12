package handler

import (
	"testing"
	"time"
)

func TestSumEnergyFillsGapsAndGroups(t *testing.T) {
	to := time.Date(2026, 11, 25, 12, 0, 0, 0, time.Local)
	from := to.Add(-3 * time.Hour)

	samples := []energySample{
		{At: from, KWh: 1},
		{At: from, KWh: 0.5}, // two units in the same hour add up
		{At: from.Add(2 * time.Hour), KWh: 2},
	}

	hourly := sumEnergy(samples, from, to, false)
	if len(hourly) != 3 || hourly[0].KWh != 1.5 || hourly[1].KWh != 0 || hourly[2].KWh != 2 {
		t.Errorf("hourly = %+v", hourly)
	}

	daily := sumEnergy(samples, from, to, true)
	if len(daily) != 1 || daily[0].KWh != 3.5 {
		t.Errorf("daily = %+v", daily)
	}
}
