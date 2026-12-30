// Test window: prints the keys and characters sent by gamekeys.exe for a few seconds.
// It never records what the user types, and only opens once the computer has been idle for a while.
#include <windows.h>
#include <cstdio>
#include <cstdlib>
static bool ours;
static LRESULT CALLBACK proc(HWND w, UINT m, WPARAM a, LPARAM b) {
	if (m == WM_KEYDOWN || m == WM_KEYUP) ours = GetMessageExtraInfo() == 0x54444B31;
	if (ours && (m == WM_KEYDOWN || m == WM_KEYUP)) std::printf("%s %d %d\n", m == WM_KEYDOWN ? "down" : "up", (int)a, (int)((b >> 16) & 0xff));
	if (ours && m == WM_CHAR) std::printf("char %d\n", (int)a);
	if (m == WM_TIMER || m == WM_DESTROY) PostQuitMessage(0);
	std::fflush(stdout);
	return DefWindowProcW(w, m, a, b);
}
int main(int argc, char **argv) {
	LASTINPUTINFO last = {sizeof(last)};
	const DWORD start = GetTickCount();
	while (GetLastInputInfo(&last) && GetTickCount() - last.dwTime < 40000) {
		if (GetTickCount() - start > 85000) { std::printf("busy\n"); return 2; }
		Sleep(500);
	}
	WNDCLASSW c = {};
	c.lpfnWndProc = proc; c.hInstance = GetModuleHandleW(nullptr); c.lpszClassName = L"keysink";
	RegisterClassW(&c);
	HWND w = CreateWindowW(L"keysink", L"TruckDeck: test clavier (se ferme seul)", WS_OVERLAPPEDWINDOW | WS_VISIBLE, 200, 200, 420, 120, nullptr, nullptr, c.hInstance, nullptr);
	SetForegroundWindow(w);
	SetTimer(w, 1, argc > 1 ? atoi(argv[1]) * 1000 : 3000, nullptr);
	std::printf("front %d\n", GetForegroundWindow() == w); std::fflush(stdout);
	MSG m;
	while (GetMessageW(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
}
