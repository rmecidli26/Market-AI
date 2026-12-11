package com.marketai.auth;

import com.marketai.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/**
 * Delivers password reset links by e-mail when SMTP is configured (SMTP_HOST). Without SMTP the
 * link is written to the server log so an operator can pass it on (development only).
 */
@Component
public class PasswordResetNotifier {
    private static final Logger log = LoggerFactory.getLogger(PasswordResetNotifier.class);
    private final ObjectProvider<JavaMailSender> mail;
    private final AppProperties props;
    private final String smtpHost;

    public PasswordResetNotifier(ObjectProvider<JavaMailSender> mail, AppProperties props,
                                 @org.springframework.beans.factory.annotation.Value("${spring.mail.host:}") String smtpHost) {
        this.mail = mail;
        this.props = props;
        this.smtpHost = smtpHost;
    }

    public boolean smtpConfigured() {
        return smtpHost != null && !smtpHost.isBlank() && mail.getIfAvailable() != null;
    }

    public void send(String email, String token) {
        String link = props.frontendUrl() + "/reset-password?token=" + token;
        if (smtpConfigured()) {
            SimpleMailMessage m = new SimpleMailMessage();
            m.setFrom(props.auth().mailFrom());
            m.setTo(email);
            m.setSubject("Market AI password reset / Şifrənin bərpası");
            m.setText("Open this link within 30 minutes to set a new password:\n" + link
                    + "\n\nYeni şifrə təyin etmək üçün bu linki 30 dəqiqə ərzində açın:\n" + link
                    + "\n\nIf you did not request this, ignore this e-mail.");
            mail.getObject().send(m);
        } else {
            log.warn("SMTP not configured - password reset link for {}: {}", email, link);
        }
    }
}
