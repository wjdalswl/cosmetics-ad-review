package io.github.cosmeticsadreview;

import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class CosmeticsAdReviewApplicationTests {

	@LocalServerPort
	private int port;

	@Test
	void startsHttpServer() {
		assertTrue(port > 0, "HTTP server must start on an assigned port");
	}

}
