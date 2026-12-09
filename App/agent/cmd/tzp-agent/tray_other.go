//go:build !windows

package main

import "context"

func runWithSystray(
	ctx context.Context,
	_ context.CancelFunc,
	_ *AgentRuntime,
	startWorkers func(),
) {
	startWorkers()
	<-ctx.Done()
}
