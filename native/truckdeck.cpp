// TruckDeck - SCS SDK plugin (ETS2 / ATS).
//
// Telemetry out and commands in, over UDP bound to 127.0.0.1 only.
// Everything runs on the game's main thread (as the SDK requires) using a
// non-blocking socket, so the plugin can never stall the game.
//
//   deck -> game : "H"            keep-alive, (re)subscribes the sender
//                  "P <mix>"      press and hold
//                  "R <mix>"      release
//                  "T <mix> [n]"  n short taps
//   game -> deck : one JSON object per datagram, "t" is the type:
//                  hello | frame | config | event

#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <string>
#include <vector>

#include "scssdk_telemetry.h"
#include "scssdk_input.h"
#include "eurotrucks2/scssdk_eut2.h"
#include "eurotrucks2/scssdk_telemetry_eut2.h"
#include "eurotrucks2/scssdk_input_eut2.h"
#include "amtrucks/scssdk_ats.h"
#include "amtrucks/scssdk_telemetry_ats.h"
#include "amtrucks/scssdk_input_ats.h"

#pragma comment(lib, "ws2_32.lib")

namespace {

constexpr int PLUGIN_VERSION = 1;
#ifndef TRUCKDECK_PORT
#define TRUCKDECK_PORT 45210
#endif
constexpr unsigned short PORT = TRUCKDECK_PORT;
constexpr ULONGLONG FRAME_INTERVAL_MS = 50;    // 20 Hz
constexpr ULONGLONG CONFIG_INTERVAL_MS = 3000; // configs are re-sent, UDP has no guarantee
constexpr ULONGLONG CLIENT_TIMEOUT_MS = 5000;
constexpr ULONGLONG TAP_MS = 60;
constexpr int MAX_QUEUED_TAPS = 12;

scs_log_t game_log = nullptr;
std::string game_id = "";

void log_message(const char *text, scs_log_type_t type = SCS_LOG_TYPE_message)
{
	if (game_log) game_log(type, text);
}

// ---------------------------------------------------------------- JSON

std::string json_string(const char *s)
{
	std::string out = "\"";
	for (; s && *s; ++s) {
		const unsigned char c = static_cast<unsigned char>(*s);
		if (c == '"' || c == '\\') { out += '\\'; out += *s; }
		else if (c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); out += b; }
		else out += *s;
	}
	return out + "\"";
}

std::string json_number(double v)
{
	if (!std::isfinite(v)) return "null";
	char b[40];
	snprintf(b, sizeof b, "%.7g", v);
	return b;
}

std::string json_position(double v)
{
	if (!std::isfinite(v)) return "null";
	char b[40];
	snprintf(b, sizeof b, "%.2f", v);
	return b;
}

std::string json_value(const scs_value_t &v)
{
	switch (v.type) {
		case SCS_VALUE_TYPE_bool: return v.value_bool.value ? "true" : "false";
		case SCS_VALUE_TYPE_s32: return std::to_string(v.value_s32.value);
		case SCS_VALUE_TYPE_u32: return std::to_string(v.value_u32.value);
		case SCS_VALUE_TYPE_s64: return std::to_string(v.value_s64.value);
		case SCS_VALUE_TYPE_u64: return std::to_string(v.value_u64.value);
		case SCS_VALUE_TYPE_float: return json_number(v.value_float.value);
		case SCS_VALUE_TYPE_double: return json_number(v.value_double.value);
		case SCS_VALUE_TYPE_string: return json_string(v.value_string.value);
		case SCS_VALUE_TYPE_dplacement:
			return "[" + json_position(v.value_dplacement.position.x) + "," + json_position(v.value_dplacement.position.y) + ","
				+ json_position(v.value_dplacement.position.z) + "," + json_number(v.value_dplacement.orientation.heading) + "]";
		default: return "null";
	}
}

// ---------------------------------------------------------------- State

struct Channel {
	const char *name;
	scs_value_type_t type;
	std::string json; // empty while the game provides no value
};

// Every value the deck displays. A channel missing from a game version simply
// fails to register and stays absent from the frames.
Channel channels[] = {
	{SCS_TELEMETRY_CHANNEL_local_scale, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_CHANNEL_game_time, SCS_VALUE_TYPE_u32},
	{SCS_TELEMETRY_CHANNEL_multiplayer_time_offset, SCS_VALUE_TYPE_s32},
	{SCS_TELEMETRY_CHANNEL_next_rest_stop, SCS_VALUE_TYPE_s32},
	{SCS_TELEMETRY_TRUCK_CHANNEL_world_placement, SCS_VALUE_TYPE_dplacement},
	{SCS_TELEMETRY_TRUCK_CHANNEL_speed, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_engine_rpm, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_displayed_gear, SCS_VALUE_TYPE_s32},
	{SCS_TELEMETRY_TRUCK_CHANNEL_cruise_control, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_parking_brake, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_motor_brake, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_retarder_level, SCS_VALUE_TYPE_u32},
	{SCS_TELEMETRY_TRUCK_CHANNEL_brake_air_pressure, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_brake_air_pressure_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_brake_air_pressure_emergency, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_brake_temperature, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_fuel, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_fuel_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_fuel_average_consumption, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_fuel_range, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_adblue, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_adblue_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_oil_pressure, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_oil_pressure_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_oil_temperature, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_water_temperature, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_water_temperature_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_battery_voltage, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_battery_voltage_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_electric_enabled, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_engine_enabled, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_lblinker, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_rblinker, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_hazard_warning, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_light_lblinker, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_light_rblinker, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_light_parking, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_light_low_beam, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_light_high_beam, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_light_beacon, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_wipers, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_differential_lock, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_lift_axle, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_trailer_lift_axle, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRUCK_CHANNEL_wear_engine, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_wear_transmission, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_wear_cabin, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_wear_chassis, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_wear_wheels, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_odometer, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_navigation_distance, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_navigation_time, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRUCK_CHANNEL_navigation_speed_limit, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_JOB_CHANNEL_cargo_damage, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRAILER_CHANNEL_connected, SCS_VALUE_TYPE_bool},
	{SCS_TELEMETRY_TRAILER_CHANNEL_wear_body, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRAILER_CHANNEL_wear_chassis, SCS_VALUE_TYPE_float},
	{SCS_TELEMETRY_TRAILER_CHANNEL_wear_wheels, SCS_VALUE_TYPE_float},
};

std::map<std::string, std::string> configs; // id -> JSON object
bool paused = true;
bool telemetry_ready = false;

// ---------------------------------------------------------------- Inputs

// Mix names, exactly as referenced by "semantical.<name>?0" in controls.sii.
const char *const INPUTS[] = {
	"engine", "engineelect", "ignitionoff", "ignitionon", "ignitionstrt", "attach",
	"frontsuspup", "frontsuspdwn", "rearsuspup", "rearsuspdwn", "suspreset", "trlrsuspup", "trlrsuspdwn",
	"cabinlight", "horn", "airhorn", "lighthorn", "beacon",
	"motorbrake", "engbraketog", "engbrakeup", "engbrakedwn", "engbrakeauto", "trailerbrake",
	"retarderup", "retarderdown", "retarder0", "retarderauto",
	"liftaxle", "liftaxlet", "slideaxlefwd", "slideaxlebwd", "slideaxleman", "diflock",
	"rwinopen", "rwinclose", "lwinopen", "lwinclose",
	"winlshadeup", "winlshadedwn", "winrshadeup", "winrshadedwn",
	"embrake", "laneassmode", "laneassist", "accmode", "tranpwrmode",
	"parkingbrake", "wipers", "wipersback", "wipers0",
	"cruiectrl", "cruiectrlinc", "cruiectrldec", "cruiectrlres",
	"light", "lightoff", "lightpark", "lighton", "hblight", "lblinker", "rblinker", "flasher4way",
	"showmirrors", "showhud", "navmap", "photo_mode", "quicksave", "screenshot", "pause", "menu", "activate",
	"radio", "radiotoggle", "radionext", "radioprev", "radioup", "radiodown", "radiofav",
	"display", "dashmapzoom", "tripreset", "infotainment", "quickpark", "parking_cams",
	"sb_activate", "sb_swap",
	"cam1", "cam2", "cam3", "cam4", "cam5", "cam6", "cam7", "cam8", "camcycle", "camreset",
	"lookleft", "lookright",
	"gearup", "geardown", "gear0", "geardrive", "gearreverse", "transemi",
	"gearsel1tgl", "gearsel2tgl",
	"adjuster", "advmouse", "advetamode", "gar_man", "advzoomin", "advzoomout", "advoptions", "services",
	"adj_seats", "adj_mirrors", "adj_lights",
	"assistact1", "assistact2", "assistact3", "assistact4", "assistact5",
	"mpptt", "name_tags", "quick_chat", "headreset",
};
constexpr size_t INPUT_COUNT = sizeof(INPUTS) / sizeof(INPUTS[0]);

struct InputState {
	bool wanted_hold = false;  // the deck key is physically down
	bool pressed = false;      // logical state for the game
	bool reported = false;     // last value handed to the game
	int taps = 0;              // taps still to play
	ULONGLONG until = 0;       // earliest time of the next change
};
InputState inputs[INPUT_COUNT];
size_t input_cursor = 0;
bool input_ready = false;

int find_input(const char *name)
{
	for (size_t i = 0; i < INPUT_COUNT; ++i) {
		if (strcmp(INPUTS[i], name) == 0) return static_cast<int>(i);
	}
	return -1;
}

void release_all_holds()
{
	for (InputState &in : inputs) { in.wanted_hold = false; in.taps = 0; }
}

// Presses always last TAP_MS so the game sees them even when a key is hit
// between two frames, and repeated taps are separated by a real release.
void update_input(InputState &in, ULONGLONG now)
{
	if (now < in.until) return;
	if (in.pressed) {
		if (in.wanted_hold && in.taps == 0) return;
		in.pressed = false;
		in.until = now + TAP_MS;
	}
	else if (in.taps > 0) {
		--in.taps;
		in.pressed = true;
		in.until = now + TAP_MS;
	}
}

// ---------------------------------------------------------------- Network

SOCKET sock = INVALID_SOCKET;
bool wsa_started = false;

struct Client { sockaddr_in address; ULONGLONG last_seen; };
std::vector<Client> clients;
ULONGLONG last_frame = 0;
ULONGLONG last_config = 0;

bool network_open()
{
	if (sock != INVALID_SOCKET) return true;
	WSADATA data;
	if (!wsa_started) {
		if (WSAStartup(MAKEWORD(2, 2), &data) != 0) return false;
		wsa_started = true;
	}
	sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
	if (sock == INVALID_SOCKET) return false;
	u_long non_blocking = 1;
	ioctlsocket(sock, FIONBIO, &non_blocking);
	// A deck that went away must not break recvfrom with WSAECONNRESET.
	BOOL report = FALSE;
	DWORD ignored = 0;
	WSAIoctl(sock, _WSAIOW(IOC_VENDOR, 12) /* SIO_UDP_CONNRESET */, &report, sizeof report, nullptr, 0, &ignored, nullptr, nullptr);

	sockaddr_in address = {};
	address.sin_family = AF_INET;
	address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	address.sin_port = htons(PORT);
	if (bind(sock, reinterpret_cast<sockaddr *>(&address), sizeof address) != 0) {
		closesocket(sock);
		sock = INVALID_SOCKET;
		return false;
	}
	return true;
}

void network_close()
{
	if (sock != INVALID_SOCKET) closesocket(sock);
	sock = INVALID_SOCKET;
	if (wsa_started) WSACleanup();
	wsa_started = false;
	clients.clear();
}

void send_to(const Client &client, const std::string &message)
{
	sendto(sock, message.data(), static_cast<int>(message.size()), 0, reinterpret_cast<const sockaddr *>(&client.address), sizeof client.address);
}

void broadcast(const std::string &message)
{
	if (sock == INVALID_SOCKET) return;
	for (const Client &client : clients) send_to(client, message);
}

std::string hello_message()
{
	return "{\"t\":\"hello\",\"version\":" + std::to_string(PLUGIN_VERSION) + ",\"game\":" + json_string(game_id.c_str())
		+ ",\"input\":" + (input_ready ? "true" : "false") + "}";
}

std::string config_message(const std::string &id, const std::string &body)
{
	return "{\"t\":\"config\",\"id\":" + json_string(id.c_str()) + ",\"v\":" + body + "}";
}

void send_configs(const Client &client)
{
	send_to(client, hello_message());
	for (const auto &entry : configs) send_to(client, config_message(entry.first, entry.second));
}

std::string frame_message()
{
	std::string out = "{\"t\":\"frame\",\"paused\":";
	out += paused ? "true" : "false";
	out += ",\"v\":{";
	bool first = true;
	for (const Channel &channel : channels) {
		if (channel.json.empty()) continue;
		if (!first) out += ',';
		first = false;
		out += '"';
		out += channel.name;
		out += "\":";
		out += channel.json;
	}
	return out + "}}";
}

void handle_command(char *text)
{
	const char kind = text[0];
	if (kind == 'H' || text[1] != ' ') return;
	char *name = text + 2;
	int count = 1;
	if (char *space = strchr(name, ' ')) {
		*space = 0;
		count = atoi(space + 1);
	}
	const int index = find_input(name);
	if (index < 0) return;
	InputState &in = inputs[index];
	switch (kind) {
		case 'P':
			if (!in.wanted_hold && in.taps < MAX_QUEUED_TAPS) ++in.taps;
			in.wanted_hold = true;
			break;
		case 'R':
			in.wanted_hold = false;
			break;
		case 'T':
			if (count < 1) count = 1;
			in.taps = in.taps + count > MAX_QUEUED_TAPS ? MAX_QUEUED_TAPS : in.taps + count;
			break;
	}
}

void network_receive(ULONGLONG now)
{
	char buffer[256];
	for (int i = 0; i < 64; ++i) {
		sockaddr_in from = {};
		int from_size = sizeof from;
		const int size = recvfrom(sock, buffer, sizeof buffer - 1, 0, reinterpret_cast<sockaddr *>(&from), &from_size);
		if (size == SOCKET_ERROR) {
			if (WSAGetLastError() == WSAEMSGSIZE) continue;
			break;
		}
		if (size == 0) continue;
		buffer[size] = 0;

		Client *known = nullptr;
		for (Client &client : clients) {
			if (client.address.sin_port == from.sin_port && client.address.sin_addr.s_addr == from.sin_addr.s_addr) known = &client;
		}
		if (known) known->last_seen = now;
		else if (clients.size() < 8) {
			clients.push_back({from, now});
			send_configs(clients.back());
		}
		if (size > 1) handle_command(buffer);
	}
}

// Called from every SDK callback that runs once per frame.
void pump()
{
	if (sock == INVALID_SOCKET) return;
	const ULONGLONG now = GetTickCount64();
	network_receive(now);

	const size_t before = clients.size();
	for (size_t i = clients.size(); i-- > 0;) {
		if (now - clients[i].last_seen > CLIENT_TIMEOUT_MS) clients.erase(clients.begin() + i);
	}
	if (before && clients.empty()) release_all_holds(); // never leave the horn stuck

	if (clients.empty()) return;
	if (now - last_config >= CONFIG_INTERVAL_MS) {
		last_config = now;
		for (const Client &client : clients) send_configs(client);
	}
	if (telemetry_ready && now - last_frame >= FRAME_INTERVAL_MS) {
		last_frame = now;
		broadcast(frame_message());
	}
}

// ---------------------------------------------------------------- Telemetry callbacks

std::string attributes_json(const scs_named_value_t *attributes)
{
	std::string out = "{";
	bool first = true;
	for (const scs_named_value_t *a = attributes; a->name; ++a) {
		if (a->index != SCS_U32_NIL) continue; // per-wheel/per-gear arrays are not displayed
		if (!first) out += ',';
		first = false;
		out += json_string(a->name) + ":" + json_value(a->value);
	}
	return out + "}";
}

SCSAPI_VOID on_frame_end(const scs_event_t, const void *const, const scs_context_t) { pump(); }

SCSAPI_VOID on_pause(const scs_event_t event, const void *const, const scs_context_t)
{
	paused = event == SCS_TELEMETRY_EVENT_paused;
}

SCSAPI_VOID on_configuration(const scs_event_t, const void *const info, const scs_context_t)
{
	const auto *config = static_cast<const scs_telemetry_configuration_t *>(info);
	const std::string id = config->id;
	if (id == SCS_TELEMETRY_CONFIG_substances) return;
	const std::string body = attributes_json(config->attributes);
	configs[id] = body;
	broadcast(config_message(id, body));
}

SCSAPI_VOID on_gameplay(const scs_event_t, const void *const info, const scs_context_t)
{
	const auto *event = static_cast<const scs_telemetry_gameplay_event_t *>(info);
	broadcast("{\"t\":\"event\",\"id\":" + json_string(event->id) + ",\"v\":" + attributes_json(event->attributes) + "}");
}

SCSAPI_VOID on_channel(const scs_string_t, const scs_u32_t, const scs_value_t *const value, const scs_context_t context)
{
	Channel *channel = static_cast<Channel *>(context);
	if (value) channel->json = json_value(*value);
	else channel->json.clear();
}

SCSAPI_RESULT on_input_event(scs_input_event_t *const event, const scs_u32_t flags, const scs_context_t)
{
	if (flags & SCS_INPUT_EVENT_CALLBACK_FLAG_first_after_activation) {
		for (InputState &in : inputs) in.reported = false;
	}
	if (flags & SCS_INPUT_EVENT_CALLBACK_FLAG_first_in_frame) {
		pump(); // also keeps commands flowing in menus, where telemetry may be idle
		const ULONGLONG now = GetTickCount64();
		for (InputState &in : inputs) update_input(in, now);
		input_cursor = 0;
	}
	for (; input_cursor < INPUT_COUNT; ++input_cursor) {
		InputState &in = inputs[input_cursor];
		if (in.reported == in.pressed) continue;
		in.reported = in.pressed;
		event->input_index = static_cast<scs_u32_t>(input_cursor);
		event->value_bool.value = in.pressed ? 1 : 0;
		return SCS_RESULT_ok;
	}
	return SCS_RESULT_not_found;
}

} // namespace

// ---------------------------------------------------------------- SDK entry points

SCSAPI_RESULT scs_telemetry_init(const scs_u32_t version, const scs_telemetry_init_params_t *const params)
{
	if (version != SCS_TELEMETRY_VERSION_1_01) return SCS_RESULT_unsupported;
	const auto *p = static_cast<const scs_telemetry_init_params_v101_t *>(params);
	game_log = p->common.log;
	game_id = p->common.game_id;

	if (!network_open()) {
		log_message("[TruckDeck] cannot open UDP port 45210 on 127.0.0.1", SCS_LOG_TYPE_error);
		return SCS_RESULT_generic_error;
	}

	const bool events_ok =
		p->register_for_event(SCS_TELEMETRY_EVENT_frame_end, on_frame_end, nullptr) == SCS_RESULT_ok
		&& p->register_for_event(SCS_TELEMETRY_EVENT_paused, on_pause, nullptr) == SCS_RESULT_ok
		&& p->register_for_event(SCS_TELEMETRY_EVENT_started, on_pause, nullptr) == SCS_RESULT_ok;
	if (!events_ok) {
		log_message("[TruckDeck] cannot register telemetry events", SCS_LOG_TYPE_error);
		return SCS_RESULT_generic_error;
	}
	p->register_for_event(SCS_TELEMETRY_EVENT_configuration, on_configuration, nullptr);
	p->register_for_event(SCS_TELEMETRY_EVENT_gameplay, on_gameplay, nullptr);

	for (Channel &channel : channels) {
		channel.json.clear();
		if (p->register_for_channel(channel.name, SCS_U32_NIL, channel.type, SCS_TELEMETRY_CHANNEL_FLAG_no_value, on_channel, &channel) != SCS_RESULT_ok) {
			log_message((std::string("[TruckDeck] channel not available: ") + channel.name).c_str(), SCS_LOG_TYPE_warning);
		}
	}

	paused = true;
	telemetry_ready = true;
	log_message("[TruckDeck] telemetry ready");
	return SCS_RESULT_ok;
}

SCSAPI_VOID scs_telemetry_shutdown(void)
{
	telemetry_ready = false;
	configs.clear();
	for (Channel &channel : channels) channel.json.clear();
	if (!input_ready) network_close();
}

SCSAPI_RESULT scs_input_init(const scs_u32_t version, const scs_input_init_params_t *const params)
{
	if (version != SCS_INPUT_VERSION_1_00) return SCS_RESULT_unsupported;
	const auto *p = static_cast<const scs_input_init_params_v100_t *>(params);
	game_log = p->common.log;
	game_id = p->common.game_id;
	if (!network_open()) return SCS_RESULT_generic_error;

	static scs_input_device_input_t descriptions[INPUT_COUNT];
	for (size_t i = 0; i < INPUT_COUNT; ++i) {
		descriptions[i] = {};
		descriptions[i].name = INPUTS[i];
		descriptions[i].display_name = INPUTS[i];
		descriptions[i].value_type = SCS_VALUE_TYPE_bool;
		inputs[i] = InputState();
	}

	scs_input_device_t device = {};
	device.name = "truckdeck";
	device.display_name = "TruckDeck";
	device.type = SCS_INPUT_DEVICE_TYPE_semantical;
	device.input_count = static_cast<scs_u32_t>(INPUT_COUNT);
	device.inputs = descriptions;
	device.input_event_callback = on_input_event;
	if (p->register_device(&device) != SCS_RESULT_ok) {
		log_message("[TruckDeck] cannot register the input device", SCS_LOG_TYPE_error);
		return SCS_RESULT_generic_error;
	}
	input_ready = true;
	log_message("[TruckDeck] controls ready");
	return SCS_RESULT_ok;
}

SCSAPI_VOID scs_input_shutdown(void)
{
	input_ready = false;
	if (!telemetry_ready) network_close();
}

BOOL APIENTRY DllMain(HMODULE, DWORD, LPVOID) { return TRUE; }
