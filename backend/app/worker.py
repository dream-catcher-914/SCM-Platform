"""Background worker entry point: python -m app.worker

For now this only starts and waits for a shutdown signal. The job queue and the
outbox dispatcher (see ARCHITECTURE.md, sections 6.4 and 6.5) will run here.
"""

import asyncio
import contextlib
import logging
import signal

from app.core.config import get_settings

logger = logging.getLogger("app.worker")


async def run() -> None:
    settings = get_settings()
    stop = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        # add_signal_handler is not available on Windows; Ctrl+C still works there.
        with contextlib.suppress(NotImplementedError):
            loop.add_signal_handler(sig, stop.set)

    logger.info("worker started (environment=%s)", settings.app_env)
    await stop.wait()
    logger.info("worker stopped")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(run())


if __name__ == "__main__":
    main()
