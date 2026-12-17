import { WORKSPACE } from "./linux.mjs";

// Resolve one component at a time, pinning both parents across a rename.
// All user input travels as argv or stdin. Never evaluate project text.
const helper = String.raw`
use strict;
use Fcntl qw(:DEFAULT :mode O_DIRECTORY O_NOFOLLOW);

my $cleanup;
END { unlink($cleanup) if defined $cleanup }
sub remove_dir {
  my ($path)=@_;
  sysopen(my $d,$path,O_RDONLY|O_DIRECTORY|O_NOFOLLOW) or exit 3;
  my $p='/proc/self/fd/'.fileno($d);
  opendir(my $dh,$p) or exit 3;
  while(defined(my $name=readdir($dh))){
    next if $name eq '.' || $name eq '..';
    my $child="$p/$name";
    my @s=lstat($child) or exit 3;
    if(S_ISDIR($s[2])){remove_dir($child)}
    else {unlink($child) or exit 3}
  }
  rmdir($path) or exit 3;
}
use Time::HiRes qw(lstat);
my ($root,$op,$path,$dest,$create,$overwrite,$recursive,$expected,$mode)=@ARGV;
my @dirs;
sub parent {
  my @parts=split m{/}, $root.$_[0];
  shift @parts;
  my $leaf=$_[0] eq '/' ? '.' : pop @parts;
  my $base='';
  for my $part (@parts) {
    sysopen(my $dir, "$base/$part", O_RDONLY|O_DIRECTORY|O_NOFOLLOW)
      or exit($!{ENOENT}?2:$!{ENOTDIR}?4:3);
    push @dirs,$dir;
    $base='/proc/self/fd/'.fileno($dir);
  }
  return ("$base/$leaf",$base);
}
sub info {
  my @s=lstat($_[0]);
  return undef unless @s;
  return {type=>S_ISDIR($s[2])?2:S_ISREG($s[2])?1:0,
    size=>$s[7],mtime=>int($s[9]*1000),ctime=>int($s[10]*1000),
    mode=>$s[2]&0777,ino=>$s[1]};
}
sub contents {
  sysopen(my $f,$_[0],O_RDONLY|O_NOFOLLOW|O_NONBLOCK) or exit 3;
  -f $f or exit 3;
  my $n=read($f,my $bytes,4194305);
  defined($n) && $n<=4194304 or exit 7;
  return $bytes;
}
my ($file,$dir)=parent($path);
my $meta=info($file);
exit 3 if $meta && !$meta->{type};
exit 2 if !$meta && $op ne 'mkdir' && $op ne 'write';
my $out={};
if ($op eq 'stat') { $out=$meta }
elsif ($op eq 'list') {
  exit 4 unless $meta->{type}==2;
  sysopen(my $d,$file,O_RDONLY|O_DIRECTORY|O_NOFOLLOW) or exit 3;
  my $p='/proc/self/fd/'.fileno($d);
  opendir(my $dh,$p) or exit 3;
  $out=[];
  while(defined(my $name=readdir($dh))){
    next if $name eq '.' || $name eq '..';
    my $s=info("$p/$name") or next;
    utf8::decode($name) or exit 3;
    push @$out,[$name,$s];
    exit 7 if @$out>8192;
  }
} elsif($op eq 'mkdir') {
  mkdir($file) or exit($!{EEXIST}?1:3);
} elsif ($op eq 'rename') {
  my ($to)=parent($dest);
  exit 1 if !$overwrite && lstat($to);
  rename($file,$to) or exit 3;
} elsif ($op eq 'delete') {
  if ($meta->{type}==2) {
    if($recursive){remove_dir($file)}
    else {rmdir($file) or exit 3}
  } else {unlink($file) or exit 3}
} elsif ($op eq 'read' || $op eq 'write') {
  exit 5 if $meta && $meta->{type}==2;
  require MIME::Base64; require Digest::SHA;
  if($op eq 'read'){
    my $bytes=contents($file);
    $out={data=>MIME::Base64::encode_base64($bytes,''),hash=>Digest::SHA::sha256_hex($bytes)};
  } else {
    exit 1 if $meta && !$overwrite;
    exit 2 if !$meta && !$create;
    local $/;
    my $bytes=MIME::Base64::decode_base64(<STDIN> // '');
    require File::Temp;
    my ($fh,$tmp)=File::Temp::tempfile(DIR=>$dir,UNLINK=>0);$cleanup=$tmp;
    print $fh $bytes or exit 7;
    close($fh) or exit 7;
    chmod($meta?$meta->{mode}:$mode,$tmp) or exit 3;
    exit 6 if $expected && (!$meta || Digest::SHA::sha256_hex(contents($file)) ne $expected);
    if ($meta) {rename($tmp,$file) or exit 3;undef $cleanup}
    else {link($tmp,$file) or exit 1}
    $out={hash=>Digest::SHA::sha256_hex($bytes),created=>$meta?0:1};
  }
} else {exit 3}
require JSON::PP; print JSON::PP::encode_json($out);
`;

export function validatePath(path, root = false) {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.includes("\0") ||
    (!(root && path === "/") &&
      path
        .slice(1)
        .split("/")
        .some((x) => !x || x === "." || x === ".."))
  )
    throw Error("NoPermissions");
}

export async function files(
  vm,
  { op, path, to, create, overwrite, recursive, hash, executable },
  bytes,
  signal,
) {
  validatePath(path, op === "list" || op === "stat");
  if (op === "rename") validatePath(to);
  if (bytes.length > 4194304) throw Error("File too large");
  const result = await vm.exec(
    "/usr/bin/perl",
    [
      "-e",
      helper,
      "--",
      WORKSPACE,
      op,
      path,
      to ?? "",
      create ? "1" : "",
      overwrite ? "1" : "",
      recursive ? "1" : "",
      hash ?? "",
      executable ? "493" : "420",
    ],
    { input: bytes.toBase64(), signal, maxBuffer: 6 * 1024 * 1024 },
  );
  if (result.exitCode)
    throw Error(
      [
        null,
        "FileExists",
        "FileNotFound",
        "NoPermissions",
        "FileNotADirectory",
        "FileIsADirectory",
        "Changed in Debian. Compare and reopen before saving.",
        "Size limit or disk full",
      ][result.exitCode] ?? "Guest file operation failed",
    );
  return JSON.parse(result.stdout);
}

export async function git(vm, { op, folder, base, sha }, signal) {
  validatePath("/" + folder);
  if (folder.includes("/")) throw Error("Invalid folder");
  const cwd = WORKSPACE + "/" + folder;
  async function run(cmd, args) {
    const result = await vm.exec(cmd, args, {
      cwd,
      signal,
      maxBuffer: 6 * 1024 * 1024,
    });
    if (result.exitCode !== 0) throw Error("Local Git operation failed");
    return result.stdout;
  }
  if ((await run("pwd", ["-P"])) !== cwd + "\n") throw Error("Invalid project");
  const command = (...args) =>
    run("/usr/bin/git", ["-c", "core.hooksPath=/dev/null", ...args]);
  if (op === "initGit") {
    await command("init", "-q");
    await command("add", "-f", "--", ".");
    await command(
      "-c",
      "user.name=Snapshot",
      "-c",
      "user.email=snapshot@localhost",
      "commit",
      "--allow-empty",
      "-qm",
      "Snapshot " + base,
    );
    return {};
  }
  if ((await command("rev-parse", "--show-toplevel")).trimEnd() !== cwd)
    throw Error("Expected local repository");
  if (op === "gitBlob") {
    if (!/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid blob");
    return {
      content: await run("sh", [
        "-ec",
        'git cat-file blob "$1" | base64 -w0',
        "git",
        sha,
      ]),
    };
  }
  const commit = (await command("rev-parse", "HEAD")).trim();
  const entries = (await command("ls-tree", "-rlz", commit))
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [mode, , sha, size] = line.slice(0, line.indexOf("\t")).split(/ +/);
      return {
        mode,
        sha,
        size: Number(size),
        path: line.slice(line.indexOf("\t") + 1),
      };
    });
  return { commit, entries };
}
