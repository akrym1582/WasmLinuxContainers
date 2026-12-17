using NUnit.Framework;
using System.Runtime.InteropServices;

public class GuestTests
{
    [Test]
    public void GuestRunsLinuxArm64()
    {
        Assert.That(RuntimeInformation.IsOSPlatform(OSPlatform.Linux), Is.True);
        Assert.That(RuntimeInformation.ProcessArchitecture, Is.EqualTo(Architecture.Arm64));
    }
}
