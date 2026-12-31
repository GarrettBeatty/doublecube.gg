#!/bin/sh
# Builds and runs the trainer with the .NET SDK, or with the copy that comes with Unity.
cd "$(dirname "$0")" || exit 1
DOTNET=$(command -v dotnet)
if [ -z "$DOTNET" ]; then
  VERSION=$(sed -n 's/^m_EditorVersion: //p' ../unity-client/ProjectSettings/ProjectVersion.txt)
  DOTNET="/Applications/Unity/Hub/Editor/$VERSION/Unity.app/Contents/Resources/Scripting/DotNetSdk/dotnet"
fi
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
"$DOTNET" build -c Release -v quiet --nologo engine-trainer.csproj -o bin/trainer >bin.log 2>&1 || { cat bin.log; exit 1; }
rm -f bin.log
exec "$DOTNET" bin/trainer/engine-trainer.dll "$@"
