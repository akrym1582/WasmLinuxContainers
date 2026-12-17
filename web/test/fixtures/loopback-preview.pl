use strict;
use warnings;
use IO::Socket::INET;
my ($port, $path) = @ARGV;
$port //= 5173;
$path //= "/home/user/workspace/index.html";
my $server = IO::Socket::INET->new(
    LocalAddr => "127.0.0.1", LocalPort => $port, Listen => 5, ReuseAddr => 1,
) or die "Could not listen on guest port $port: $!\n";
$SIG{PIPE} = "IGNORE";
print "Serving the workspace's index.html on guest port $port\n";
while (my $client = $server->accept) {
    eval {
        local $SIG{ALRM} = sub { die "request timeout\n"; };
        alarm 2;
        my $request = "";
        while (length($request) < 8192 && $request !~ /\r?\n\r?\n/s) {
            my $n = sysread($client, my $chunk, 1024);
            die "closed\n" unless $n;
            $request .= $chunk;
        }
        my ($code, $body) = ("404 Not Found", "Not found.");
        if ($request =~ m{\AGET / HTTP/1\.[01]\r?\n} && length($request) < 8192) {
            if (open(my $file, "<:raw", $path)) {
                my $n = read($file, $body, 524289);
                close($file);
                ($code, $body) = !defined($n) ? ("500 Internal Server Error", "Read failed.")
                    : $n > 524288 ? ("413 Content Too Large", "Preview exceeds 512 KiB.")
                    : ("200 OK", $body);
            }
        }
        print $client "HTTP/1.1 $code\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ",
            length($body), "\r\nConnection: close\r\n\r\n", $body;
        close($client);
        alarm 0;
    };
    alarm 0;
    close($client) if defined(fileno($client));
}
