<?php
echo 'PHP version: ' . PHP_VERSION . '<br>';
echo 'pdo_sqlite: '; var_dump(extension_loaded('pdo_sqlite'));
echo '<br>pdo_mysql: '; var_dump(extension_loaded('pdo_mysql'));
echo '<br>web root: ' . __DIR__;
echo '<br>parent writable: '; var_dump(is_writable(dirname(__DIR__)));
