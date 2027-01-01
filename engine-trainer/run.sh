#!/bin/sh
# Builds and runs the trainer with the .NET SDK, or with the copy that comes with Unity.
cd "$(dirname "$0")" || exit 1
DOTNET=$(command -v dotnet)
if [ -z "$DOTNET" ]; then
  DOTNET=$(ls /Applications/Unity/Hub/Editor/*/Unity.app/Contents/Resources/Scripting/DotNetSdk/dotnet 2>/dev/null | tail -1)
  [ -n "$DOTNET" ] || { echo "Install the .NET 10 SDK first: https://dotnet.microsoft.com/download"; exit 1; }
fi
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
"$DOTNET" build -c Release -v quiet --nologo engine-trainer.csproj -o bin/trainer >bin.log 2>&1 || { cat bin.log; exit 1; }
rm -f bin.log
exec "$DOTNET" bin/trainer/engine-trainer.dll "$@"
