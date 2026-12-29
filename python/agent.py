"""Create the "Coding Assistant" Managed Agent once and print its ID.

Managed Agents are persistent and versioned: run this script one time, store
the printed ID in CODING_AGENT_ID, and pass that ID to every sessions.create().
While CODING_AGENT_ID is set, the script refuses to create a duplicate agent.
"""

import os
import sys
from collections.abc import Callable, Mapping
from typing import Any

AGENT_ID_ENV = "CODING_AGENT_ID"
MODEL = "claude-opus-5"


def build_agent_params() -> dict[str, Any]:
    """Agent config: built-in tools on, web access off, risky calls evaluated."""
    return {
        "name": "Coding Assistant",
        "model": MODEL,
        "system": "You are a helpful coding assistant. Write clean, well-documented code.",
        "tools": [
            {
                "type": "agent_toolset_20260401",
                "default_config": {
                    "enabled": True,
                    "permission_policy": {"type": "auto"},
                },
                "configs": [
                    {"name": "web_fetch", "enabled": False},
                    {"name": "web_search", "enabled": False},
                ],
            },
        ],
    }


def main(
    env: Mapping[str, str] = os.environ,
    client_factory: Callable[[], Any] | None = None,
) -> int:
    existing_id = env.get(AGENT_ID_ENV)
    if existing_id:
        print(
            f"{AGENT_ID_ENV} is already set ({existing_id}); not creating another agent."
        )
        return 0

    import anthropic

    client = (client_factory or anthropic.Anthropic)()
    try:
        agent = client.beta.agents.create(**build_agent_params())
    except anthropic.AuthenticationError:
        print(
            "Authentication failed: run `ant auth login` or set ANTHROPIC_API_KEY.",
            file=sys.stderr,
        )
        return 1
    except anthropic.BadRequestError as e:
        print(f"The agent config was rejected: {e.message}", file=sys.stderr)
        return 1
    except anthropic.APIStatusError as e:
        print(f"API error ({e.status_code}): {e.message}", file=sys.stderr)
        return 1
    except anthropic.APIConnectionError:
        print(
            "Could not reach the Anthropic API. Check the network connection.",
            file=sys.stderr,
        )
        return 1

    print(f"Agent ID: {agent.id}, version: {agent.version}")
    print(f"Save it and reuse it for every session: export {AGENT_ID_ENV}={agent.id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
