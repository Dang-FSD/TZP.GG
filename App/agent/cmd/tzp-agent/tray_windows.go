//go:build windows

package main

import (
	"context"
	"encoding/binary"
	"fmt"
	"os/exec"

	"fyne.io/systray"
	"github.com/tzp-gg/tzp-agent/internal/config"
)

func openBrowser(url string) {
	_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

// buildTrayICO creates a crisp 16x16 32-bit BGRA ICO badge in memory (zero external asset dependencies).
func buildTrayICO() []byte {
	const w, h = 16, 16
	pixelBytes := w * h * 4
	maskBytes := ((w + 31) / 32) * 4 * h
	dibSize := 40 + pixelBytes + maskBytes

	buf := make([]byte, 6+16+dibSize)
	// ICONDIR
	binary.LittleEndian.PutUint16(buf[0:2], 0)
	binary.LittleEndian.PutUint16(buf[2:4], 1) // ICO
	binary.LittleEndian.PutUint16(buf[4:6], 1) // 1 image
	// ICONDIRENTRY
	buf[6] = w
	buf[7] = h
	buf[8] = 0
	buf[9] = 0
	binary.LittleEndian.PutUint16(buf[10:12], 1)
	binary.LittleEndian.PutUint16(buf[12:14], 32)
	binary.LittleEndian.PutUint32(buf[14:18], uint32(dibSize))
	binary.LittleEndian.PutUint32(buf[18:22], 22)

	// BITMAPINFOHEADER
	off := 22
	binary.LittleEndian.PutUint32(buf[off:off+4], 40)
	binary.LittleEndian.PutUint32(buf[off+4:off+8], w)
	binary.LittleEndian.PutUint32(buf[off+8:off+12], h*2)
	binary.LittleEndian.PutUint16(buf[off+12:off+14], 1)
	binary.LittleEndian.PutUint16(buf[off+14:off+16], 32)

	// Pixel data (bottom-up BGRA): deep navy badge with electric cyan TZP diamond
	pxOff := off + 40
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			idx := pxOff + ((h-1-y)*w+x)*4
			dx := x - 8
			if dx < 0 {
				dx = -dx
			}
			dy := y - 8
			if dy < 0 {
				dy = -dy
			}
			if dx+dy <= 4 {
				// Electric cyan core (#38BDF8 -> B=248, G=189, R=56)
				buf[idx], buf[idx+1], buf[idx+2], buf[idx+3] = 248, 189, 56, 255
			} else if dx+dy <= 6 {
				// Royal cobalt bevel (#2563EB -> B=235, G=99, R=37)
				buf[idx], buf[idx+1], buf[idx+2], buf[idx+3] = 235, 99, 37, 255
			} else {
				// Dark Esports slate (#0F172A -> B=42, G=23, R=15)
				buf[idx], buf[idx+1], buf[idx+2], buf[idx+3] = 42, 23, 15, 255
			}
		}
	}
	return buf
}

func runWithSystray(
	ctx context.Context,
	cancel context.CancelFunc,
	rt *AgentRuntime,
	startWorkers func(),
) {
	onReady := func() {
		systray.SetIcon(buildTrayICO())
		systray.SetTitle("TZP.GG")
		systray.SetTooltip("TZP.GG SC2 Local Agent (Warden-Safe)")

		mStatus := systray.AddMenuItem("Status: IDLE (Connected)", "Current SC2 Client state")
		mStatus.Disable()
		systray.AddSeparator()

		mDash := systray.AddMenuItem("Mở Dashboard TZP.GG", "Open Real-time Profile & Stats Dashboard")
		mLive := systray.AddMenuItem("Mở Live Hub (Màn hình phụ)", "Open Second-Monitor Live Hub")
		mPair := systray.AddMenuItem("Ghép nối lại thiết bị", "Open Device Pairing Settings")
		systray.AddSeparator()

		pauseTitle := func() string {
			if rt.autoUpload.Load() {
				return "Tạm dừng Auto-Upload"
			}
			return "Tiếp tục Auto-Upload"
		}
		mToggleUpload := systray.AddMenuItem(pauseTitle(), "Toggle automatic replay upload")
		systray.AddSeparator()

		mQuit := systray.AddMenuItem("Thoát (Quit)", "Exit TZP.GG Local Agent")

		rt.onStatus = func(state string) {
			mStatus.SetTitle(fmt.Sprintf("Status: %s", state))
		}

		startWorkers()

		go func() {
			for {
				select {
				case <-ctx.Done():
					systray.Quit()
					return
				case <-mDash.ClickedCh:
					openBrowser(rt.cfg.WebURL + "/profile")
				case <-mLive.ClickedCh:
					openBrowser(rt.cfg.WebURL + "/live")
				case <-mPair.ClickedCh:
					openBrowser(rt.cfg.WebURL + "/devices")
				case <-mToggleUpload.ClickedCh:
					next := !rt.autoUpload.Load()
					rt.autoUpload.Store(next)
					rt.cfg.AutoUpload = next
					_ = config.Save(rt.cfg)
					mToggleUpload.SetTitle(pauseTitle())
				case <-mQuit.ClickedCh:
					cancel()
					systray.Quit()
					return
				}
			}
		}()
	}

	systray.Run(onReady, func() { cancel() })
}
