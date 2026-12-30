// Presses keyboard keys for HaulMP functions that the game SDK does not cover (tablet, CB radio, chat).
// It runs outside the game and only acts while one of the programs given as arguments is in front,
// so nothing is ever typed into another window.
//   stdin:  D <vk> | U <vk> | T <vk> | M <vk> <0|1> <utf-8 text>   (M: open the chat, type, Enter if 1)
//   stdout: ok | focus (game not in front) | blocked (refused by Windows)
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <iostream>
#include <set>
#include <sstream>
#include <string>
#include <vector>

/** Marks our own key presses, so that the test window can ignore what the user types. */
static const ULONG_PTR MARK = 0x54444B31;

static std::vector<std::wstring> targets;
static std::set<WORD> held;
static HKL layout = nullptr;

static bool in_front() {
	HWND window = GetForegroundWindow();
	DWORD pid = 0;
	DWORD thread = window ? GetWindowThreadProcessId(window, &pid) : 0;
	HANDLE process = pid ? OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid) : nullptr;
	if (!process) return false;
	wchar_t file[1024];
	DWORD size = 1024;
	const bool known = QueryFullProcessImageNameW(process, 0, file, &size) != 0;
	CloseHandle(process);
	if (!known) return false;
	const wchar_t *name = wcsrchr(file, L'\\');
	name = name ? name + 1 : file;
	for (const std::wstring &t : targets) {
		if (_wcsicmp(t.c_str(), name) == 0) {
			layout = GetKeyboardLayout(thread);
			return true;
		}
	}
	return false;
}

static bool key(WORD vk, bool down) {
	INPUT input = {};
	input.type = INPUT_KEYBOARD;
	const UINT code = MapVirtualKeyExW(vk, MAPVK_VK_TO_VSC_EX, layout);
	input.ki.dwExtraInfo = MARK;
	input.ki.wVk = vk;
	input.ki.wScan = static_cast<WORD>(code & 0xff);
	input.ki.dwFlags = ((code >> 8) == 0xe0 ? KEYEVENTF_EXTENDEDKEY : 0) | (down ? 0 : KEYEVENTF_KEYUP);
	return SendInput(1, &input, sizeof(input)) == 1;
}

static bool tap(WORD vk) {
	const bool sent = key(vk, true);
	Sleep(50);
	return key(vk, false) && sent;
}

static void unicode(wchar_t c) {
	INPUT input[2] = {};
	input[0].type = input[1].type = INPUT_KEYBOARD;
	input[0].ki.dwExtraInfo = input[1].ki.dwExtraInfo = MARK;
	input[0].ki.wScan = input[1].ki.wScan = c;
	input[0].ki.dwFlags = KEYEVENTF_UNICODE;
	input[1].ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
	SendInput(2, input, sizeof(INPUT));
}

/** Types like a keyboard would when the layout has the character, which more programs understand. */
static void type(wchar_t c) {
	const SHORT found = VkKeyScanExW(c, layout);
	const int shift = (found >> 8) & 0xff;
	const bool plain = (c >= L'a' && c <= L'z') || (c >= L'A' && c <= L'Z') || (c >= L'0' && c <= L'9') || wcschr(L" /.,!?'-:", c);
	if (!plain || found == -1 || (shift & ~1) || (GetKeyState(VK_CAPITAL) & 1)) return unicode(c);
	const WORD vk = static_cast<WORD>(found & 0xff);
	if (shift) key(VK_SHIFT, true);
	key(vk, true);
	Sleep(8);
	key(vk, false);
	if (shift) key(VK_SHIFT, false);
}

static const char *message(WORD open, bool send, const std::string &utf8) {
	wchar_t text[256];
	const int length = MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, text, 256);
	if (length <= 1) return "ok";
	if (!tap(open)) return "blocked";
	Sleep(200);
	for (int i = 0; i < length - 1; i++) {
		if (!in_front()) return "focus";
		if (text[i] >= 32) type(text[i]);
		Sleep(10);
	}
	if (send) {
		Sleep(60);
		if (!in_front()) return "focus";
		tap(VK_RETURN);
	}
	return "ok";
}

int wmain(int argc, wchar_t **argv) {
	for (int i = 1; i < argc; i++) targets.push_back(argv[i]);
	std::string line;
	while (std::getline(std::cin, line)) {
		if (!line.empty() && line.back() == '\r') line.pop_back();
		std::istringstream in(line);
		char command = 0;
		int vk = 0;
		if (!(in >> command >> vk) || vk <= 0 || vk > 254) continue;
		const WORD code = static_cast<WORD>(vk);
		const char *reply = "ok";
		if (command == 'U') {
			// Always honoured, even when the game is no longer in front: a key must never stay down.
			if (held.erase(code)) key(code, false);
		} else if (!in_front()) {
			reply = "focus";
		} else if (command == 'D') {
			if (key(code, true)) held.insert(code);
			else reply = "blocked";
		} else if (command == 'T') {
			if (!tap(code)) reply = "blocked";
		} else if (command == 'M') {
			int send = 0;
			in >> send;
			in.get();
			std::string text;
			std::getline(in, text);
			reply = message(code, send == 1, text);
		}
		std::puts(reply);
		std::fflush(stdout);
	}
	for (const WORD code : held) key(code, false);
	return 0;
}
