// Minimal stand-in for ETS2: loads truckdeck.dll the way the game does, drives a
// truck along a scripted scenario and applies the semantical inputs it receives,
// so the whole chain can be exercised without the game.
//
//   fakegame.exe <truckdeck.dll> [seconds] [x z heading]
#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>
#include <vector>
#include "scssdk_telemetry.h"
#include "scssdk_input.h"
#include "eurotrucks2/scssdk_eut2.h"
#include "eurotrucks2/scssdk_telemetry_eut2.h"

typedef SCSAPI_RESULT_FPTR(telemetry_init_fn)(const scs_u32_t, const scs_telemetry_init_params_t *const);
typedef SCSAPI_RESULT_FPTR(input_init_fn)(const scs_u32_t, const scs_input_init_params_t *const);
typedef SCSAPI_VOID_FPTR(shutdown_fn)(void);

struct Reg { scs_telemetry_channel_callback_t cb; scs_context_t ctx; scs_value_type_t type; };
std::map<std::string, Reg> regs;
std::map<scs_event_t, scs_telemetry_event_callback_t> events;
scs_input_device_t device; std::vector<std::string> names; bool have_device = false;

SCSAPI_VOID do_log(const scs_log_type_t t, const scs_string_t m) { printf("log[%d] %s\n", t, m); fflush(stdout); }
SCSAPI_RESULT reg_event(const scs_event_t e, const scs_telemetry_event_callback_t cb, const scs_context_t) { events[e] = cb; return SCS_RESULT_ok; }
SCSAPI_RESULT unreg_event(const scs_event_t e) { events.erase(e); return SCS_RESULT_ok; }
SCSAPI_RESULT reg_channel(const scs_string_t n, const scs_u32_t, const scs_value_type_t t, const scs_u32_t, const scs_telemetry_channel_callback_t cb, const scs_context_t c) { regs[n] = {cb, c, t}; return SCS_RESULT_ok; }
SCSAPI_RESULT unreg_channel(const scs_string_t n, const scs_u32_t, const scs_value_type_t) { regs.erase(n); return SCS_RESULT_ok; }
SCSAPI_RESULT reg_device(const scs_input_device_t *const d) { device = *d; have_device = true; for (scs_u32_t i = 0; i < d->input_count; ++i) names.push_back(d->inputs[i].name); return SCS_RESULT_ok; }

void set(const char *n, double v) {
	auto it = regs.find(n); if (it == regs.end()) return;
	scs_value_t val = {}; val.type = it->second.type;
	switch (val.type) {
		case SCS_VALUE_TYPE_bool: val.value_bool.value = v != 0; break;
		case SCS_VALUE_TYPE_s32: val.value_s32.value = (int)v; break;
		case SCS_VALUE_TYPE_u32: val.value_u32.value = (unsigned)v; break;
		default: val.value_float.value = (float)v;
	}
	it->second.cb(n, SCS_U32_NIL, &val, it->second.ctx);
}
void place(double x, double z, double h) {
	auto it = regs.find("truck.world.placement"); if (it == regs.end()) return;
	scs_value_t v = {}; v.type = SCS_VALUE_TYPE_dplacement;
	v.value_dplacement.position = {x, 10, z}; v.value_dplacement.orientation.heading = (float)h;
	it->second.cb("truck.world.placement", SCS_U32_NIL, &v, it->second.ctx);
}
scs_named_value_t attr(const char *n, const char *s) { scs_named_value_t a = {}; a.name = n; a.index = SCS_U32_NIL; a.value.type = SCS_VALUE_TYPE_string; a.value.value_string.value = s; return a; }
scs_named_value_t attrf(const char *n, float f) { scs_named_value_t a = {}; a.name = n; a.index = SCS_U32_NIL; a.value.type = SCS_VALUE_TYPE_float; a.value.value_float.value = f; return a; }
scs_named_value_t attru(const char *n, unsigned u) { scs_named_value_t a = {}; a.name = n; a.index = SCS_U32_NIL; a.value.type = SCS_VALUE_TYPE_u32; a.value.value_u32.value = u; return a; }
scs_named_value_t attrq(const char *n, unsigned long long u) { scs_named_value_t a = {}; a.name = n; a.index = SCS_U32_NIL; a.value.type = SCS_VALUE_TYPE_u64; a.value.value_u64.value = u; return a; }
void config(const char *id, std::vector<scs_named_value_t> a) { a.push_back({}); scs_telemetry_configuration_t c = {id, a.data()}; events[SCS_TELEMETRY_EVENT_configuration](SCS_TELEMETRY_EVENT_configuration, &c, nullptr); }
void gameplay(const char *id, std::vector<scs_named_value_t> a) { a.push_back({}); scs_telemetry_gameplay_event_t c = {id, a.data()}; events[SCS_TELEMETRY_EVENT_gameplay](SCS_TELEMETRY_EVENT_gameplay, &c, nullptr); }

int main(int argc, char **argv) {
	HMODULE dll = LoadLibraryA(argv[1]);
	if (!dll) { printf("LoadLibrary failed %lu\n", GetLastError()); return 1; }
	const double seconds = argc > 2 ? atof(argv[2]) : 10;
	double x = argc > 4 ? atof(argv[3]) : 0, z = argc > 4 ? atof(argv[4]) : 0;
	const double heading = argc > 5 ? atof(argv[5]) : 0.5, angle = heading * 6.283185307;

	auto tinit = (telemetry_init_fn)GetProcAddress(dll, "scs_telemetry_init");
	auto iinit = (input_init_fn)GetProcAddress(dll, "scs_input_init");
	auto tstop = (shutdown_fn)GetProcAddress(dll, "scs_telemetry_shutdown");
	auto istop = (shutdown_fn)GetProcAddress(dll, "scs_input_shutdown");
	scs_telemetry_init_params_v101_t tp = {};
	tp.common.game_name = "Fake"; tp.common.game_id = SCS_GAME_ID_EUT2; tp.common.game_version = SCS_TELEMETRY_EUT2_GAME_VERSION_CURRENT; tp.common.log = do_log;
	tp.register_for_event = reg_event; tp.unregister_from_event = unreg_event; tp.register_for_channel = reg_channel; tp.unregister_from_channel = unreg_channel;
	printf("telemetry init: %d\n", tinit(SCS_TELEMETRY_VERSION_1_01, &tp));
	scs_input_init_params_v100_t ip = {};
	ip.common = tp.common; ip.register_device = reg_device;
	printf("input init: %d, %zu inputs, %zu channels\n", iinit(SCS_INPUT_VERSION_1_00, &ip), names.size(), regs.size());
	fflush(stdout);

	config("truck", {attr("brand", "Scania"), attr("name", "S 2016"), attrf("fuel.capacity", 1000), attrf("adblue.capacity", 80), attrf("rpm.limit", 2500), attru("retarder.steps", 4), attru("gears.forward", 12)});
	config("job", {attr("source.city", "Calais"), attr("source.city.id", "calais"), attr("destination.city", "Lyon"), attr("destination.city.id", "lyon"),
		attr("destination.company", "Trameri"), attr("destination.company.id", "trameri"), attr("cargo", "Fromage"), attrq("income", 24350), attru("delivery.time", 4000), attru("planned_distance.km", 760)});
	events[SCS_TELEMETRY_EVENT_started](SCS_TELEMETRY_EVENT_started, nullptr, nullptr);

	std::map<std::string, double> s = {{"engine", 1}, {"parkingbrake", 0}, {"light", 1}};
	double cruise = 0, retarder = 0, speed = 22, gear = 12, damage = 0.01;
	const ULONGLONG begin = GetTickCount64(); bool fined = false;
	while ((GetTickCount64() - begin) / 1000.0 < seconds) {
		const double t = (GetTickCount64() - begin) / 1000.0;
		if (have_device) for (scs_u32_t flags = SCS_INPUT_EVENT_CALLBACK_FLAG_first_in_frame;; flags = 0) {
			scs_input_event_t e = {};
			if (device.input_event_callback(&e, flags, device.callback_context) != SCS_RESULT_ok) break;
			const std::string n = names[e.input_index];
			printf("%.3f input %s = %d\n", t, n.c_str(), e.value_bool.value); fflush(stdout);
			if (!e.value_bool.value) continue;
			if (n == "cruiectrl") cruise = cruise ? 0 : speed;
			else if (n == "cruiectrlinc") cruise += 1 / 3.6; else if (n == "cruiectrldec") cruise -= 1 / 3.6;
			else if (n == "retarderup") retarder = min(4, retarder + 1); else if (n == "retarderdown") retarder = max(0, retarder - 1);
			else if (n == "gearup") gear++; else if (n == "geardown") gear--;
			else s[n] = !s[n];
		}
		speed = 22 + 3.5 * sin(t / 4); x -= sin(angle) * speed / 60; z -= cos(angle) * speed / 60;
		if (t > 6) damage = 0.03;
		place(x, z, heading);
		set("truck.speed", speed); set("truck.engine.rpm", 1250 + 250 * sin(t / 3)); set("truck.displayed.gear", gear); set("truck.cruise_control", cruise);
		set("truck.navigation.speed.limit", 80 / 3.6); set("truck.navigation.distance", 412000 - t * 400); set("truck.navigation.time", 19800 - t * 19);
		set("game.time", 3500 + t * 19 / 60); set("rest.stop", 310 - t * 19 / 60); set("local.scale", 19); set("truck.brake.retarder", retarder);
		set("truck.fuel.amount", 612); set("truck.fuel.range", 1830); set("truck.fuel.consumption.average", 0.31); set("truck.adblue", 61);
		set("truck.brake.air.pressure", 121); set("truck.oil.pressure", 64); set("truck.oil.temperature", 88); set("truck.water.temperature", 81); set("truck.brake.temperature", 95); set("truck.battery.voltage", 27.8);
		set("truck.odometer", 184220); set("truck.electric.enabled", 1); set("truck.engine.enabled", s["engine"]); set("truck.brake.parking", s["parkingbrake"]); set("truck.brake.motor", s["motorbrake"]);
		const bool blink = fmod(t, 0.8) < 0.4;
		set("truck.lblinker", s["lblinker"]); set("truck.rblinker", s["rblinker"]); set("truck.hazard.warning", s["flasher4way"]);
		set("truck.light.lblinker", blink && (s["lblinker"] || s["flasher4way"])); set("truck.light.rblinker", blink && (s["rblinker"] || s["flasher4way"]));
		set("truck.light.parking", s["light"]); set("truck.light.beam.low", s["light"]); set("truck.light.beam.high", s["hblight"]); set("truck.light.beacon", s["beacon"]);
		set("truck.wipers", s["wipers"]); set("truck.differential_lock", s["diflock"]); set("truck.lift_axle", s["liftaxle"]); set("truck.trailer.lift_axle", s["liftaxlet"]); set("trailer.connected", !s["attach"]);
		set("truck.wear.engine", 0.012); set("truck.wear.transmission", 0.008); set("truck.wear.cabin", damage); set("truck.wear.chassis", 0.02); set("truck.wear.wheels", 0.015);
		set("job.cargo.damage", damage / 3); set("trailer.wear.body", 0.004); set("trailer.wear.chassis", 0.006); set("trailer.wear.wheels", 0.009);
		if (t > 9 && !fined) { fined = true; gameplay("player.fined", {attr("fine.offence", "speeding_camera"), attrq("fine.amount", 550)}); }
		events[SCS_TELEMETRY_EVENT_frame_end](SCS_TELEMETRY_EVENT_frame_end, nullptr, nullptr);
		Sleep(16);
	}
	istop(); tstop(); FreeLibrary(dll); printf("clean shutdown\n");
}
