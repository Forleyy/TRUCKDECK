// Runs the real gamekeys.cpp with a pretend keyboard: nothing is sent to Windows.
// Pretends that the desktop (explorer.exe) is the game, and prints what a program would receive.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <cstdio>
static HWND front() { return GetShellWindow(); }
static UINT WINAPI pretend(UINT count, LPINPUT list, int) {
	static BYTE state[256];
	const HKL layout = GetKeyboardLayout(GetWindowThreadProcessId(front(), nullptr));
	for (UINT i = 0; i < count; i++) {
		const KEYBDINPUT &k = list[i].ki;
		const bool down = !(k.dwFlags & KEYEVENTF_KEYUP);
		if (k.dwFlags & KEYEVENTF_UNICODE) {
			if (down) std::printf("char %d\n", k.wScan);
			continue;
		}
		state[k.wVk] = down ? 0x80 : 0;
		std::printf("%s %d %d\n", down ? "down" : "up", k.wVk, k.wScan);
		wchar_t c[8];
		if (down && ToUnicodeEx(k.wVk, k.wScan, state, c, 8, 4, layout) == 1) std::printf("char %d\n", c[0]);
	}
	return count;
}
#define GetForegroundWindow front
#define SendInput pretend
#include "gamekeys.cpp"
